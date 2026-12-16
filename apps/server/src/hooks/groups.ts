import { randomUUID } from 'node:crypto';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';

import { ROOT_ERROR } from '@/configs/index.js';
import { db, schemas } from '@/database/index.js';

import type { UserGroupInfo } from '@repo/types';

const defaultMemberPageSize = 30;
const maxMemberPageSize = 100;

/**
 * 读取用户组、成员和仍被引用的资料库数量。
 *
 * @param userGroupId 用户组标识。
 * @returns 用户组详情。
 */
export async function getUserGroup(
  userGroupId: string,
): Promise<UserGroupInfo> {
  const [group] = await db
    .select()
    .from(schemas.user_group)
    .where(eq(schemas.user_group.user_group_id, userGroupId))
    .limit(1);
  if (!group) throw new ROOT_ERROR('用户组不存在');
  const [members, libraries] = await Promise.all([
    db
      .select({ value: count() })
      .from(schemas.user_group_member)
      .where(eq(schemas.user_group_member.user_group_id, userGroupId)),
    db
      .select({ value: count() })
      .from(schemas.library_grants)
      .where(
        and(
          eq(schemas.library_grants.subject_id, userGroupId),
          eq(schemas.library_grants.subject_type, 'group'),
        ),
      ),
  ]);
  return {
    userGroupId: group.user_group_id,
    name: group.name,
    description: group.description,
    memberCount: members[0]?.value ?? 0,
    libraryCount: libraries[0]?.value ?? 0,
  };
}

/**
 * 分页读取用户组成员。
 *
 * @param userGroupId 用户组标识。
 * @param search 昵称、登录名或邮箱关键词。
 * @param limit 分页区间。
 * @param withCount 是否计算匹配数量。
 * @returns 当前页成员和匹配数量。
 */
export async function listUserGroupMembers(
  userGroupId: string,
  search?: string,
  limit?: number[],
  withCount?: boolean,
) {
  await requireUserGroupExists(userGroupId);
  const where = memberSearchWhere(userGroupId, search);
  const [start = 0, end = defaultMemberPageSize] = limit ?? [];
  const pageSize = Math.min(Math.max(end - start, 0), maxMemberPageSize);
  const [list, totalRows] = await Promise.all([
    db
      .select({
        userId: schemas.user.user_id,
        nickname: schemas.user.nickname,
        username: schemas.user.username,
        email: schemas.user.email,
      })
      .from(schemas.user_group_member)
      .innerJoin(
        schemas.user,
        eq(schemas.user.user_id, schemas.user_group_member.user_id),
      )
      .where(where)
      .orderBy(
        desc(schemas.user_group_member.create_timestamp),
        schemas.user.user_id,
      )
      .offset(Math.max(start, 0))
      .limit(pageSize),
    withCount
      ? db
          .select({ value: count() })
          .from(schemas.user_group_member)
          .innerJoin(
            schemas.user,
            eq(schemas.user.user_id, schemas.user_group_member.user_id),
          )
          .where(where)
      : Promise.resolve([]),
  ]);
  const total = totalRows[0]?.value ?? 0;
  if (withCount && start > 0 && start >= total) {
    const lastStart =
      Math.floor((total - 1) / Math.max(pageSize, 1)) * pageSize;
    const lastList = await db
      .select({
        userId: schemas.user.user_id,
        nickname: schemas.user.nickname,
        username: schemas.user.username,
        email: schemas.user.email,
      })
      .from(schemas.user_group_member)
      .innerJoin(
        schemas.user,
        eq(schemas.user.user_id, schemas.user_group_member.user_id),
      )
      .where(where)
      .orderBy(
        desc(schemas.user_group_member.create_timestamp),
        schemas.user.user_id,
      )
      .offset(Math.max(lastStart, 0))
      .limit(pageSize);
    return { list: lastList, count: total };
  }
  return { list, count: total };
}

/**
 * 搜索当前用户组尚未包含的启用用户。
 *
 * @param userGroupId 用户组标识。
 * @param search 昵称、登录名或邮箱关键词。
 * @param limit 分页区间。
 * @param withCount 是否计算匹配数量。
 * @returns 当前页候选用户和匹配数量。
 */
export async function searchUserGroupCandidates(
  userGroupId: string,
  search?: string,
  limit?: number[],
  withCount?: boolean,
) {
  await requireUserGroupExists(userGroupId);
  const where = candidateSearchWhere(userGroupId, search);
  const [start = 0, end = defaultMemberPageSize] = limit ?? [];
  const pageSize = Math.min(Math.max(end - start, 0), maxMemberPageSize);
  const [list, total] = await Promise.all([
    db
      .select({
        userId: schemas.user.user_id,
        nickname: schemas.user.nickname,
        username: schemas.user.username,
        email: schemas.user.email,
      })
      .from(schemas.user)
      .where(where)
      .orderBy(
        schemas.user.nickname,
        schemas.user.username,
        schemas.user.user_id,
      )
      .offset(Math.max(start, 0))
      .limit(pageSize),
    withCount
      ? db.select({ value: count() }).from(schemas.user).where(where)
      : Promise.resolve([]),
  ]);
  const countValue = total[0]?.value ?? 0;
  if (withCount && start > 0 && start >= countValue) {
    const lastStart =
      Math.floor((countValue - 1) / Math.max(pageSize, 1)) * pageSize;
    const lastList = await db
      .select({
        userId: schemas.user.user_id,
        nickname: schemas.user.nickname,
        username: schemas.user.username,
        email: schemas.user.email,
      })
      .from(schemas.user)
      .where(where)
      .orderBy(
        schemas.user.nickname,
        schemas.user.username,
        schemas.user.user_id,
      )
      .offset(Math.max(lastStart, 0))
      .limit(pageSize);
    return { list: lastList, count: countValue };
  }
  return { list, count: countValue };
}

/**
 * 按差量维护用户组成员，可将当前搜索结果一次性加入。
 *
 * @param userGroupId 用户组标识。
 * @param input 新增、移除用户标识或批量加入关键词。
 * @param actorUserId 当前操作者。
 * @returns 更新后的用户组统计。
 */
export async function saveUserGroupMembers(
  userGroupId: string,
  input: {
    addUserIds?: string[];
    removeUserIds?: string[];
    addMatchingSearch?: string;
  },
  actorUserId: string,
) {
  await requireUserGroupExists(userGroupId);
  const addUserIds = [
    ...new Set((input.addUserIds ?? []).map((id) => id.trim()).filter(Boolean)),
  ];
  const removeUserIds = [
    ...new Set(
      (input.removeUserIds ?? []).map((id) => id.trim()).filter(Boolean),
    ),
  ];
  const now = new Date();

  await db.transaction(async (tx) => {
    const [group] = await tx
      .select({ id: schemas.user_group.user_group_id })
      .from(schemas.user_group)
      .where(eq(schemas.user_group.user_group_id, userGroupId))
      .for('update');
    if (!group) throw new ROOT_ERROR('用户组不存在');
    if (input.addMatchingSearch !== undefined) {
      const keyword = input.addMatchingSearch.trim();
      const pattern = `%${escapeLikePattern(keyword)}%`;
      let cursor = '';
      while (true) {
        const where = and(
          eq(schemas.user.available, true),
          sql`${schemas.user.user_id} > ${cursor}`,
          notInArray(
            schemas.user.user_id,
            tx
              .select({ user_id: schemas.user_group_member.user_id })
              .from(schemas.user_group_member)
              .where(eq(schemas.user_group_member.user_group_id, userGroupId)),
          ),
          keyword
            ? or(
                ilike(schemas.user.nickname, pattern),
                ilike(schemas.user.username, pattern),
                ilike(schemas.user.email, pattern),
              )
            : undefined,
        );
        const candidates = await tx
          .select({ id: schemas.user.user_id })
          .from(schemas.user)
          .where(where)
          .orderBy(schemas.user.user_id)
          .limit(500);
        if (!candidates.length) break;
        await tx
          .insert(schemas.user_group_member)
          .values(
            candidates.map(({ id }) => ({
              user_group_id: userGroupId,
              user_id: id,
              create_user_id: actorUserId,
              create_timestamp: now,
            })),
          )
          .onConflictDoNothing();
        cursor = candidates[candidates.length - 1]!.id;
      }
    }
    if (addUserIds.length) {
      const users: { id: string }[] = [];
      for (let start = 0; start < addUserIds.length; start += 500) {
        users.push(
          ...(await tx
            .select({ id: schemas.user.user_id })
            .from(schemas.user)
            .where(
              and(
                inArray(
                  schemas.user.user_id,
                  addUserIds.slice(start, start + 500),
                ),
                eq(schemas.user.available, true),
              ),
            )),
        );
      }
      if (users.length !== addUserIds.length) {
        throw new ROOT_ERROR('非法参数');
      }
      for (let start = 0; start < users.length; start += 500) {
        await tx
          .insert(schemas.user_group_member)
          .values(
            users.slice(start, start + 500).map(({ id }) => ({
              user_group_id: userGroupId,
              user_id: id,
              create_user_id: actorUserId,
              create_timestamp: now,
            })),
          )
          .onConflictDoNothing();
      }
    }
    if (removeUserIds.length) {
      for (let start = 0; start < removeUserIds.length; start += 500) {
        await tx
          .delete(schemas.user_group_member)
          .where(
            and(
              eq(schemas.user_group_member.user_group_id, userGroupId),
              inArray(
                schemas.user_group_member.user_id,
                removeUserIds.slice(start, start + 500),
              ),
            ),
          );
      }
    }
  });
  return await getUserGroup(userGroupId);
}

function memberSearchWhere(userGroupId: string, search?: string) {
  const keyword = search?.trim();
  return and(
    eq(schemas.user_group_member.user_group_id, userGroupId),
    keyword
      ? or(
          ilike(schemas.user.nickname, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.username, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.email, `%${escapeLikePattern(keyword)}%`),
        )
      : undefined,
  );
}

/** 分页接口只验证用户组存在，避免每次搜索都重新统计完整成员数。 */
async function requireUserGroupExists(userGroupId: string) {
  const [group] = await db
    .select({ id: schemas.user_group.user_group_id })
    .from(schemas.user_group)
    .where(eq(schemas.user_group.user_group_id, userGroupId))
    .limit(1);
  if (!group) throw new ROOT_ERROR('用户组不存在');
}

function candidateSearchWhere(userGroupId: string, search?: string) {
  const keyword = search?.trim();
  return and(
    eq(schemas.user.available, true),
    notInArray(
      schemas.user.user_id,
      db
        .select({ user_id: schemas.user_group_member.user_id })
        .from(schemas.user_group_member)
        .where(eq(schemas.user_group_member.user_group_id, userGroupId)),
    ),
    keyword
      ? or(
          ilike(schemas.user.nickname, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.username, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.email, `%${escapeLikePattern(keyword)}%`),
        )
      : undefined,
  );
}

/** 将用户输入转义为字面 LIKE 关键词，避免 `%` 和 `_` 扩大匹配范围。 */
function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

/**
 * 删除用户组，并去掉资料库里引用该组的授权。
 *
 * @param userGroupId 用户组标识。
 * @returns 删除完成后结束。
 */
export async function deleteUserGroup(userGroupId: string) {
  const group = await getUserGroup(userGroupId);
  await db.transaction(async (tx) => {
    const [lockedGroup] = await tx
      .select({ id: schemas.user_group.user_group_id })
      .from(schemas.user_group)
      .where(eq(schemas.user_group.user_group_id, userGroupId))
      .for('update');
    if (!lockedGroup) throw new ROOT_ERROR('用户组不存在');
    await tx
      .delete(schemas.library_grants)
      .where(
        and(
          eq(schemas.library_grants.subject_type, 'group'),
          eq(schemas.library_grants.subject_id, userGroupId),
        ),
      );
    await tx
      .delete(schemas.user_group_member)
      .where(eq(schemas.user_group_member.user_group_id, userGroupId));
    await tx
      .delete(schemas.user_group)
      .where(eq(schemas.user_group.user_group_id, userGroupId));
  });
  return group.libraryCount;
}
