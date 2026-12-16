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

import { ROOT, ROOT_ERROR } from '@/configs/index.js';
import { db, schemas } from '@/database/index.js';
import { requireLibraryAccess } from './library-access.js';

import type { LibraryGrantInfo, LibraryGrantInput } from '@repo/types';

const maxLibrarySubjectPageSize = 100;

/**
 * 用完整名单替换资料库授权，并保留至少一个管理员。
 *
 * @param libraryId 资料库标识。
 * @param grants 期望保留的授权。
 * @param userId 当前管理员。
 * @returns 保存后的授权列表。
 */
export async function saveLibraryGrants(
  libraryId: string,
  grants: LibraryGrantInput[],
  userId: string,
): Promise<LibraryGrantInfo[]> {
  await requireLibraryAccess(libraryId, userId, 'manager', 'admin');
  const merged = new Map<string, LibraryGrantInput>();
  for (const grant of grants) {
    if (grant.subjectType !== 'user' && grant.subjectType !== 'group') {
      throw new ROOT_ERROR('非法参数');
    }
    if (grant.role !== 'user' && grant.role !== 'manager') {
      throw new ROOT_ERROR('非法参数');
    }
    const subjectId = grant.subjectId.trim();
    if (!subjectId) throw new ROOT_ERROR('非法参数');
    const key = `${grant.subjectType}:${subjectId}`;
    const current = merged.get(key);
    if (!current || grant.role === 'manager') {
      merged.set(key, {
        subjectType: grant.subjectType,
        subjectId,
        role: current?.role === 'manager' ? 'manager' : grant.role,
      });
    }
  }
  const nextGrants = [...merged.values()];
  if (!nextGrants.some((grant) => grant.role === 'manager')) {
    throw new ROOT_ERROR('认证: 权限不足');
  }
  // 内置系统管理员不存于用户表，但其显式授权仍需保留，不能参与普通用户存在性校验。
  const userIds = nextGrants
    .filter(
      (grant) =>
        grant.subjectType === 'user' &&
        grant.subjectId !== ROOT.SYS_ADMIN_USER_ID,
    )
    .map((grant) => grant.subjectId);
  const groupIds = nextGrants
    .filter((grant) => grant.subjectType === 'group')
    .map((grant) => grant.subjectId);
  const users: { id: string }[] = [];
  const groups: { id: string }[] = [];
  for (let start = 0; start < userIds.length; start += 500) {
    users.push(
      ...(await db
        .select({ id: schemas.user.user_id })
        .from(schemas.user)
        .where(
          inArray(schemas.user.user_id, userIds.slice(start, start + 500)),
        )),
    );
  }
  for (let start = 0; start < groupIds.length; start += 500) {
    groups.push(
      ...(await db
        .select({ id: schemas.user_group.user_group_id })
        .from(schemas.user_group)
        .where(
          inArray(
            schemas.user_group.user_group_id,
            groupIds.slice(start, start + 500),
          ),
        )),
    );
  }
  if (users.length !== userIds.length || groups.length !== groupIds.length) {
    throw new ROOT_ERROR('非法参数');
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .select({ id: schemas.libraries.library_id })
      .from(schemas.libraries)
      .where(eq(schemas.libraries.library_id, libraryId))
      .for('update');
    await requireLibraryAccess(libraryId, userId, 'manager', 'admin', tx);
    await tx
      .delete(schemas.library_grants)
      .where(eq(schemas.library_grants.library_id, libraryId));
    for (let start = 0; start < nextGrants.length; start += 500) {
      await tx.insert(schemas.library_grants).values(
        nextGrants.slice(start, start + 500).map((grant) => ({
          library_grant_id: randomUUID(),
          library_id: libraryId,
          subject_type: grant.subjectType,
          subject_id: grant.subjectId,
          role: grant.role,
          create_user_id: userId,
          create_timestamp: now,
          last_update_user_id: userId,
          last_update_timestamp: now,
        })),
      );
    }
  });
  const firstPage = await listLibraryGrants(libraryId, {
    limit: [0, maxLibrarySubjectPageSize],
    withCount: true,
  });
  const result = [...firstPage.list];
  for (
    let start = firstPage.list.length;
    start < firstPage.count;
    start += maxLibrarySubjectPageSize
  ) {
    const page = await listLibraryGrants(libraryId, {
      limit: [start, start + maxLibrarySubjectPageSize],
    });
    result.push(...page.list);
    if (!page.list.length) break;
  }
  return result;
}

/**
 * 为资料库新增主体授权，支持按筛选条件由服务端批量处理。
 *
 * @param libraryId 资料库标识。
 * @param input 新增主体、查询条件和资料库身份。
 * @param userId 当前管理员。
 * @returns 更新后的资料库授权名单。
 */
export async function addLibraryGrants(
  libraryId: string,
  input: {
    subjectType: 'user' | 'group';
    subjectIds?: string[];
    search?: string;
    role: 'user' | 'manager';
  },
  userId: string,
): Promise<void> {
  await requireLibraryAccess(libraryId, userId, 'manager', 'admin');
  if (input.subjectType !== 'user' && input.subjectType !== 'group') {
    throw new ROOT_ERROR('非法参数');
  }
  if (input.role !== 'user' && input.role !== 'manager') {
    throw new ROOT_ERROR('非法参数');
  }
  const subjectIds = [
    ...new Set((input.subjectIds ?? []).map((id) => id.trim()).filter(Boolean)),
  ];
  const search = input.search?.trim();
  if (!subjectIds.length && search === undefined) {
    throw new ROOT_ERROR('非法参数');
  }
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .select({ id: schemas.libraries.library_id })
      .from(schemas.libraries)
      .where(eq(schemas.libraries.library_id, libraryId))
      .for('update');
    await requireLibraryAccess(libraryId, userId, 'manager', 'admin', tx);
    if (subjectIds.length) {
      const ordinaryUserIds = subjectIds.filter(
        (id) => id !== ROOT.SYS_ADMIN_USER_ID,
      );
      const availableUsers: { id: string }[] = [];
      if (input.subjectType === 'user') {
        for (let start = 0; start < ordinaryUserIds.length; start += 500) {
          availableUsers.push(
            ...(await tx
              .select({ id: schemas.user.user_id })
              .from(schemas.user)
              .where(
                and(
                  inArray(
                    schemas.user.user_id,
                    ordinaryUserIds.slice(start, start + 500),
                  ),
                  eq(schemas.user.available, true),
                ),
              )),
          );
        }
      } else {
        for (let start = 0; start < subjectIds.length; start += 500) {
          availableUsers.push(
            ...(await tx
              .select({ id: schemas.user_group.user_group_id })
              .from(schemas.user_group)
              .where(
                inArray(
                  schemas.user_group.user_group_id,
                  subjectIds.slice(start, start + 500),
                ),
              )),
          );
        }
      }
      const includesSystemAdmin =
        input.subjectType === 'user' &&
        subjectIds.includes(ROOT.SYS_ADMIN_USER_ID);
      const expectedSubjectCount =
        subjectIds.length - Number(includesSystemAdmin);
      if (availableUsers.length !== expectedSubjectCount) {
        throw new ROOT_ERROR('非法参数');
      }
      for (let start = 0; start < subjectIds.length; start += 500) {
        await tx
          .insert(schemas.library_grants)
          .values(
            subjectIds.slice(start, start + 500).map((subjectId) => ({
              library_grant_id: randomUUID(),
              library_id: libraryId,
              subject_type: input.subjectType,
              subject_id: subjectId,
              role: input.role,
              create_user_id: userId,
              create_timestamp: now,
              last_update_user_id: userId,
              last_update_timestamp: now,
            })),
          )
          .onConflictDoNothing();
      }
    }

    if (search !== undefined) {
      if (input.subjectType === 'user' && systemAdminSubject(search).length) {
        await tx
          .insert(schemas.library_grants)
          .values({
            library_grant_id: randomUUID(),
            library_id: libraryId,
            subject_type: 'user',
            subject_id: ROOT.SYS_ADMIN_USER_ID,
            role: input.role,
            create_user_id: userId,
            create_timestamp: now,
            last_update_user_id: userId,
            last_update_timestamp: now,
          })
          .onConflictDoNothing();
      }
      let cursor: string | undefined;
      while (true) {
        const pattern = `%${escapeLikePattern(search)}%`;
        const existingIds = tx
          .select({ subject_id: schemas.library_grants.subject_id })
          .from(schemas.library_grants)
          .where(
            and(
              eq(schemas.library_grants.library_id, libraryId),
              eq(schemas.library_grants.subject_type, input.subjectType),
            ),
          );
        const candidates =
          input.subjectType === 'user'
            ? await tx
                .select({ id: schemas.user.user_id })
                .from(schemas.user)
                .where(
                  and(
                    eq(schemas.user.available, true),
                    cursor
                      ? sql`${schemas.user.user_id} < ${cursor}`
                      : undefined,
                    notInArray(schemas.user.user_id, existingIds),
                    or(
                      ilike(schemas.user.nickname, pattern),
                      ilike(schemas.user.username, pattern),
                      ilike(schemas.user.email, pattern),
                    ),
                  ),
                )
                .orderBy(desc(schemas.user.user_id))
                .limit(500)
            : await tx
                .select({ id: schemas.user_group.user_group_id })
                .from(schemas.user_group)
                .where(
                  and(
                    cursor
                      ? sql`${schemas.user_group.user_group_id} < ${cursor}`
                      : undefined,
                    notInArray(schemas.user_group.user_group_id, existingIds),
                    ilike(schemas.user_group.name, pattern),
                  ),
                )
                .orderBy(desc(schemas.user_group.user_group_id))
                .limit(500);
        if (!candidates.length) break;
        await tx
          .insert(schemas.library_grants)
          .values(
            candidates.map(({ id }) => ({
              library_grant_id: randomUUID(),
              library_id: libraryId,
              subject_type: input.subjectType,
              subject_id: id,
              role: input.role,
              create_user_id: userId,
              create_timestamp: now,
              last_update_user_id: userId,
              last_update_timestamp: now,
            })),
          )
          .onConflictDoNothing();
        cursor = candidates[candidates.length - 1]!.id;
      }
    }
  });
}

/**
 * 读取资料库显式授权，并带上用户昵称或用户组名称。
 *
 * @param libraryId 资料库标识。
 * @returns 授权展示行。
 */
export async function listLibraryGrants(
  libraryId: string,
  options: {
    search?: string;
    subjectType?: 'user' | 'group';
    role?: 'user' | 'manager';
    limit?: number[];
    withCount?: boolean;
  } = {},
): Promise<{
  list: LibraryGrantInfo[];
  count: number;
  managerCount: number;
}> {
  const keyword = options.search?.trim();
  const [start = 0, end = 30] = options.limit ?? [];
  const pageSize = Math.min(
    Math.max(end - start, 0),
    maxLibrarySubjectPageSize,
  );
  const baseWhere = and(
    eq(schemas.library_grants.library_id, libraryId),
    options.subjectType
      ? eq(schemas.library_grants.subject_type, options.subjectType)
      : undefined,
    options.role ? eq(schemas.library_grants.role, options.role) : undefined,
    keyword
      ? or(
          ilike(schemas.user.nickname, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.username, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.email, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user_group.name, `%${escapeLikePattern(keyword)}%`),
        )
      : undefined,
  );
  const [grants, countRows, managerRows] = await Promise.all([
    db
      .select()
      .from(schemas.library_grants)
      .leftJoin(
        schemas.user,
        and(
          eq(schemas.library_grants.subject_type, 'user'),
          eq(schemas.library_grants.subject_id, schemas.user.user_id),
        ),
      )
      .leftJoin(
        schemas.user_group,
        and(
          eq(schemas.library_grants.subject_type, 'group'),
          eq(
            schemas.library_grants.subject_id,
            schemas.user_group.user_group_id,
          ),
        ),
      )
      .where(baseWhere)
      .orderBy(
        desc(schemas.library_grants.create_timestamp),
        schemas.library_grants.library_grant_id,
      )
      .offset(Math.max(start, 0))
      .limit(pageSize),
    options.withCount
      ? db
          .select({ value: count() })
          .from(schemas.library_grants)
          .leftJoin(
            schemas.user,
            and(
              eq(schemas.library_grants.subject_type, 'user'),
              eq(schemas.library_grants.subject_id, schemas.user.user_id),
            ),
          )
          .leftJoin(
            schemas.user_group,
            and(
              eq(schemas.library_grants.subject_type, 'group'),
              eq(
                schemas.library_grants.subject_id,
                schemas.user_group.user_group_id,
              ),
            ),
          )
          .where(baseWhere)
      : Promise.resolve([]),
    db
      .select({ value: count() })
      .from(schemas.library_grants)
      .where(
        and(
          eq(schemas.library_grants.library_id, libraryId),
          eq(schemas.library_grants.role, 'manager'),
        ),
      ),
  ]);
  return {
    list: grants.map(({ library_grants: grant, user, user_group }) => ({
      libraryGrantId: grant.library_grant_id,
      subjectType: grant.subject_type,
      subjectId: grant.subject_id,
      subjectName: grantDisplayName(
        grant.subject_type,
        grant.subject_id,
        grant.subject_type === 'user'
          ? displaySubjectName(user?.nickname ?? '', user?.username ?? '')
          : user_group?.name,
      ),
      subjectUsername:
        grant.subject_type === 'user' ? user?.username : undefined,
      subjectEmail: grant.subject_type === 'user' ? user?.email : undefined,
      role: grant.role,
      createdBy: grant.create_user_id,
      createdAt: grant.create_timestamp,
    })),
    count: countRows[0]?.value ?? 0,
    managerCount: managerRows[0]?.value ?? 0,
  };
}

/**
 * 按授予标识批量更新或撤销授权。
 *
 * @param libraryId 资料库标识。
 * @param input 待移除授权 ID 或单条身份修改。
 * @param userId 当前管理员。
 */
export async function updateLibraryGrants(
  libraryId: string,
  input: {
    removeGrantIds?: string[];
    update?: {
      subjectType: 'user' | 'group';
      subjectId: string;
      role: 'user' | 'manager';
    };
  },
  userId: string,
) {
  await requireLibraryAccess(libraryId, userId, 'manager', 'admin');
  const removeGrantIds = [...new Set(input.removeGrantIds ?? [])];
  if (Boolean(removeGrantIds.length) === Boolean(input.update)) {
    throw new ROOT_ERROR('非法参数');
  }
  await db.transaction(async (tx) => {
    await tx
      .select({ id: schemas.libraries.library_id })
      .from(schemas.libraries)
      .where(eq(schemas.libraries.library_id, libraryId))
      .for('update');
    await requireLibraryAccess(libraryId, userId, 'manager', 'admin', tx);
    if (input.update) {
      if (
        (input.update.subjectType !== 'user' &&
          input.update.subjectType !== 'group') ||
        (input.update.role !== 'user' && input.update.role !== 'manager')
      ) {
        throw new ROOT_ERROR('非法参数');
      }
      const current = await tx
        .select({ role: schemas.library_grants.role })
        .from(schemas.library_grants)
        .where(
          and(
            eq(schemas.library_grants.library_id, libraryId),
            eq(schemas.library_grants.subject_type, input.update.subjectType),
            eq(schemas.library_grants.subject_id, input.update.subjectId),
          ),
        )
        .limit(1);
      if (!current.length) throw new ROOT_ERROR('非法参数');
      if (current[0]!.role === 'manager' && input.update.role !== 'manager') {
        const [managerCount] = await tx
          .select({ value: count() })
          .from(schemas.library_grants)
          .where(
            and(
              eq(schemas.library_grants.library_id, libraryId),
              eq(schemas.library_grants.role, 'manager'),
            ),
          );
        if ((managerCount?.value ?? 0) <= 1) {
          throw new ROOT_ERROR('认证: 权限不足');
        }
      }
      await tx
        .update(schemas.library_grants)
        .set({
          role: input.update.role,
          last_update_user_id: userId,
          last_update_timestamp: new Date(),
        })
        .where(
          and(
            eq(schemas.library_grants.library_id, libraryId),
            eq(schemas.library_grants.subject_type, input.update.subjectType),
            eq(schemas.library_grants.subject_id, input.update.subjectId),
          ),
        );
    }
    if (removeGrantIds.length) {
      const targets: { id: string; role: 'user' | 'manager' }[] = [];
      for (let start = 0; start < removeGrantIds.length; start += 500) {
        targets.push(
          ...(await tx
            .select({
              id: schemas.library_grants.library_grant_id,
              role: schemas.library_grants.role,
            })
            .from(schemas.library_grants)
            .where(
              and(
                eq(schemas.library_grants.library_id, libraryId),
                inArray(
                  schemas.library_grants.library_grant_id,
                  removeGrantIds.slice(start, start + 500),
                ),
              ),
            )),
        );
      }
      if (targets.length !== removeGrantIds.length) {
        throw new ROOT_ERROR('非法参数');
      }
      const removedManagers = targets.filter(
        (grant) => grant.role === 'manager',
      ).length;
      const [managerCount] = await tx
        .select({ value: count() })
        .from(schemas.library_grants)
        .where(
          and(
            eq(schemas.library_grants.library_id, libraryId),
            eq(schemas.library_grants.role, 'manager'),
          ),
        );
      if ((managerCount?.value ?? 0) - removedManagers < 1) {
        throw new ROOT_ERROR('认证: 权限不足');
      }
      for (let start = 0; start < targets.length; start += 500) {
        await tx.delete(schemas.library_grants).where(
          and(
            eq(schemas.library_grants.library_id, libraryId),
            inArray(
              schemas.library_grants.library_grant_id,
              targets.slice(start, start + 500).map((target) => target.id),
            ),
          ),
        );
      }
    }
  });
}

/**
 * 按名称搜索可授权的用户或用户组。
 *
 * @param subjectType 用户或用户组。
 * @param search 名称关键词。
 * @returns 当前页候选项和匹配数量。
 */
export async function searchLibrarySubjects(
  libraryId: string,
  subjectType: 'user' | 'group',
  search?: string,
  limit?: number[],
  withCount?: boolean,
) {
  const keyword = search?.trim();
  const [start = 0, end = 20] = limit ?? [];
  const pageSize = Math.min(
    Math.max(end - start, 0),
    maxLibrarySubjectPageSize,
  );
  if (subjectType === 'group') {
    const where = and(
      notInArray(
        schemas.user_group.user_group_id,
        db
          .select({ subject_id: schemas.library_grants.subject_id })
          .from(schemas.library_grants)
          .where(
            and(
              eq(schemas.library_grants.library_id, libraryId),
              eq(schemas.library_grants.subject_type, 'group'),
            ),
          ),
      ),
      keyword
        ? ilike(schemas.user_group.name, `%${escapeLikePattern(keyword)}%`)
        : undefined,
    );
    const [list, countRows] = await Promise.all([
      db
        .select({
          id: schemas.user_group.user_group_id,
          name: schemas.user_group.name,
        })
        .from(schemas.user_group)
        .where(where)
        .orderBy(schemas.user_group.name, schemas.user_group.user_group_id)
        .offset(Math.max(start, 0))
        .limit(pageSize),
      withCount
        ? db.select({ value: count() }).from(schemas.user_group).where(where)
        : Promise.resolve([]),
    ]);
    return { list, count: countRows[0]?.value ?? 0 };
  }
  const where = and(
    eq(schemas.user.available, true),
    notInArray(
      schemas.user.user_id,
      db
        .select({ subject_id: schemas.library_grants.subject_id })
        .from(schemas.library_grants)
        .where(
          and(
            eq(schemas.library_grants.library_id, libraryId),
            eq(schemas.library_grants.subject_type, 'user'),
          ),
        ),
    ),
    keyword
      ? or(
          ilike(schemas.user.nickname, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.username, `%${escapeLikePattern(keyword)}%`),
          ilike(schemas.user.email, `%${escapeLikePattern(keyword)}%`),
        )
      : undefined,
  );
  const [existingAdmin, userCountRows] = await Promise.all([
    db
      .select({ id: schemas.library_grants.library_grant_id })
      .from(schemas.library_grants)
      .where(
        and(
          eq(schemas.library_grants.library_id, libraryId),
          eq(schemas.library_grants.subject_type, 'user'),
          eq(schemas.library_grants.subject_id, ROOT.SYS_ADMIN_USER_ID),
        ),
      )
      .limit(1),
    withCount
      ? db.select({ value: count() }).from(schemas.user).where(where)
      : Promise.resolve([]),
  ]);
  const admin = existingAdmin.length ? [] : systemAdminSubject(keyword);
  const userOffset = Math.max(start - admin.length, 0);
  const userLimit = Math.max(pageSize - (start === 0 ? admin.length : 0), 0);
  const rows = userLimit
    ? await db
        .select({
          id: schemas.user.user_id,
          name: schemas.user.nickname,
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
        .offset(userOffset)
        .limit(userLimit)
    : [];
  return {
    list: [
      ...(start === 0 ? admin : []),
      ...rows.map((row) => ({
        id: row.id,
        name: displaySubjectName(row.name, ''),
        username: row.username,
        email: row.email,
      })),
    ],
    count: (userCountRows[0]?.value ?? 0) + admin.length,
  };
}

/** 内置管理员不在用户表里，按昵称、用户名或「系统管理员」参与搜索。 */
function systemAdminSubject(keyword?: string) {
  const nickname = ROOT.authorization.admin.nickname?.trim() ?? '';
  const username = ROOT.authorization.admin.username;
  const text = `${nickname} ${username} 系统管理员`.toLowerCase();
  if (keyword && !text.includes(keyword.toLowerCase())) return [];
  return [{ id: ROOT.SYS_ADMIN_USER_ID, name: '系统管理员' }];
}

/** 内置管理员不在用户表里，用配置里的昵称。 */
function grantDisplayName(
  subjectType: string,
  subjectId: string,
  lookedUp: string | undefined,
) {
  if (subjectType === 'user' && subjectId === ROOT.SYS_ADMIN_USER_ID) {
    return '系统管理员';
  }
  if (lookedUp) return displaySubjectName(lookedUp, '');
  return subjectId;
}

/** 昵称为空时用用户名，避免授权名单里出现空白对象。 */
function displaySubjectName(name: string, username: string) {
  const label = name.trim();
  if (label && label !== '-') return label;
  const account = username.trim();
  if (account) return account;
  return label;
}

/** 将用户输入转义为字面 LIKE 关键词，避免 `%` 和 `_` 扩大匹配范围。 */
function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}
