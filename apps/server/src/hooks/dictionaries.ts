import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, ilike, isNull, ne, or } from 'drizzle-orm';
import { db, schemas } from '@/database/index.js';
import { ROOT_ERROR } from '@/configs/index.js';
import { defineCache } from '@/hooks/cache/index.js';
import type { DbTransaction } from '@/database/index.js';
import type {
  DictionaryCategoryInput,
  DictionaryInput,
  DictionaryItemInput,
  DictionaryItemInfo,
  DictionaryOption,
  DictionaryQuery,
  DictionaryTagType,
} from '@repo/types';

const types = schemas.dictionary;
const categories = schemas.dictionary_category;
const categoryMembers = schemas.dictionary_category_member;
const items = schemas.dictionary_item;
/** 字典项回显样式的合法枚举；导入与接口写入共用同一白名单。 */
const dictionaryTagTypes: readonly DictionaryTagType[] = [
  'default',
  'blue',
  'green',
  'orange',
  'red',
];
/** 防止脏数据造成的父级环形引用导致上溯死循环。 */
const maxCategoryDepth = 32;
/** 业务选项缓存；管理修改后失效，Redis 故障时回源，TTL 为一小时（毫秒）。 */
const optionsCache = defineCache<DictionaryOption[]>({
  name: 'system.dictionary',
  label: '数据字典',
  ttl: 60 * 60 * 1_000,
  inspectable: true,
});

/** 写操作锁定所属类型，串行处理类型删除、启停和字典项变更。 */
export async function lockDictionaryForWrite(tx: DbTransaction, id: string) {
  const [row] = await tx
    .select()
    .from(types)
    .where(eq(types.id, id))
    .for('update');
  if (!row) {
    throw new ROOT_ERROR('字典不存在');
  }
  return row;
}

/** 字典项目变化后使对应业务选项缓存失效。 */
export async function clearDictionaryOptionCache(dictionaryId: string) {
  const [dictionary] = await db
    .select({ code: types.code })
    .from(types)
    .where(eq(types.id, dictionaryId))
    .limit(1);
  if (dictionary) await optionsCache.del(dictionary.code);
}

/** 唯一约束冲突提供业务提示，其余异常保持原样。 */
function throwWriteError(error: unknown): never {
  let cause = error;
  if (error instanceof Error && error.cause) {
    cause = error.cause;
  }
  if (
    cause &&
    typeof cause === 'object' &&
    'code' in cause &&
    cause.code === '23505'
  ) {
    throw new ROOT_ERROR('字典编码或字典值已存在');
  }
  throw error;
}

/** 按接口约定解析半开分页区间，限制单次查询数量。 */
function pageRange(limit: number[] = [0, 20]) {
  const [start, end] = limit;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end - start > 100
  ) {
    throw new ROOT_ERROR('非法参数', '每页需查询 1 至 100 条记录');
  }
  return { offset: start, size: end - start };
}

/** 分页查询字典类型，名称或编码按关键词匹配。 */
export async function listDictionaries(query: DictionaryQuery) {
  const page = pageRange(query.limit);
  const filters = [];
  const search = query.search?.trim();
  if (search) {
    filters.push(
      or(ilike(types.name, `%${search}%`), ilike(types.code, `%${search}%`)),
    );
  }
  if (query.enabled !== undefined) {
    filters.push(eq(types.enabled, query.enabled));
  }
  if (query.categoryId === '') {
    filters.push(isNull(categoryMembers.category_id));
  } else if (query.categoryId) {
    filters.push(eq(categoryMembers.category_id, query.categoryId));
  }
  const where = and(...filters);
  const [list, totals, itemCounts] = await Promise.all([
    db
      .select({
        id: types.id,
        code: types.code,
        name: types.name,
        enabled: types.enabled,
        remark: types.remark,
        categoryId: categoryMembers.category_id,
        categoryName: categories.name,
      })
      .from(types)
      .leftJoin(categoryMembers, eq(categoryMembers.dictionary_id, types.id))
      .leftJoin(categories, eq(categories.id, categoryMembers.category_id))
      .where(where)
      .orderBy(desc(types.create_timestamp), asc(types.id))
      .offset(page.offset)
      .limit(page.size),
    db
      .select({ value: count() })
      .from(types)
      .leftJoin(categoryMembers, eq(categoryMembers.dictionary_id, types.id))
      .where(where),
    db
      .select({ dictionaryId: items.dictionary_id, value: count() })
      .from(items)
      .groupBy(items.dictionary_id),
  ]);
  const countByDictionary = new Map(
    itemCounts.map((row) => [row.dictionaryId, row.value]),
  );
  return {
    list: list.map((row) => ({
      ...row,
      itemCount: countByDictionary.get(row.id) ?? 0,
    })),
    count: totals[0].value,
  };
}

/** 管理端层级树一次性返回全量分类、字典类型与字典项数量；数据量为数百级，不分页。 */
export async function listDictionaryTree() {
  const [categoryRows, dictionaryRows, itemCounts] = await Promise.all([
    db
      .select({
        id: categories.id,
        parentId: categories.parent_id,
        code: categories.code,
        name: categories.name,
        remark: categories.remark,
        sort: categories.sort,
      })
      .from(categories)
      .orderBy(asc(categories.sort), asc(categories.name), asc(categories.id)),
    db
      .select({
        id: types.id,
        code: types.code,
        name: types.name,
        enabled: types.enabled,
        remark: types.remark,
        categoryId: categoryMembers.category_id,
        categoryName: categories.name,
      })
      .from(types)
      .leftJoin(categoryMembers, eq(categoryMembers.dictionary_id, types.id))
      .leftJoin(categories, eq(categories.id, categoryMembers.category_id))
      .orderBy(asc(types.create_timestamp), asc(types.id)),
    db
      .select({ dictionaryId: items.dictionary_id, value: count() })
      .from(items)
      .groupBy(items.dictionary_id),
  ]);
  const countByDictionary = new Map(
    itemCounts.map((row) => [row.dictionaryId, row.value]),
  );
  return {
    categories: categoryRows,
    dictionaries: dictionaryRows.map((row) => ({
      ...row,
      itemCount: countByDictionary.get(row.id) ?? 0,
    })),
  };
}

/** 把字典归入一个分类；空分类标识表示未分类。 */
export async function setDictionaryCategory(
  dictionaryId: string,
  categoryId: string | undefined,
  operator: string,
) {
  await db.transaction(async (tx) => {
    const [dictionary] = await tx
      .select({ id: types.id })
      .from(types)
      .where(eq(types.id, dictionaryId))
      .for('update');
    if (!dictionary) throw new ROOT_ERROR('字典不存在');
    let category: { id: string } | undefined;
    if (categoryId) {
      [category] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.id, categoryId))
        .limit(1);
      if (!category) throw new ROOT_ERROR('非法参数', '字典分类不存在');
    }
    if (!category) {
      await tx
        .delete(categoryMembers)
        .where(eq(categoryMembers.dictionary_id, dictionaryId));
      return;
    }
    const now = new Date();
    await tx
      .insert(categoryMembers)
      .values({
        dictionary_id: dictionaryId,
        category_id: category.id,
        create_user_id: operator,
        create_timestamp: now,
        last_update_user_id: operator,
        last_update_timestamp: now,
      })
      .onConflictDoUpdate({
        target: categoryMembers.dictionary_id,
        set: {
          category_id: category.id,
          last_update_user_id: operator,
          last_update_timestamp: now,
        },
      });
  });
}

/** 按层级、名称和顺序列出字典分类。 */
export async function listDictionaryCategories() {
  return await db
    .select({
      id: categories.id,
      parentId: categories.parent_id,
      code: categories.code,
      name: categories.name,
      remark: categories.remark,
      sort: categories.sort,
    })
    .from(categories)
    .orderBy(asc(categories.sort), asc(categories.name), asc(categories.id));
}

/** 校验并归一分类编码：空串归 null，非空必须满足字典编码规则。 */
function normalizeCategoryCode(code: string | null | undefined) {
  const value = (code ?? '').trim();
  if (!value) {
    return null;
  }
  if (!/^[a-z][a-z0-9_]*$/.test(value)) {
    throw new ROOT_ERROR(
      '非法参数',
      '分类编码需以小写字母开头且仅含小写字母、数字和下划线',
    );
  }
  return value;
}

/** 校验父分类存在，并沿父级链上溯防止把分类挂到自身或其子级下。 */
async function assertCategoryParentValid(
  parentId: string,
  selfId: string | undefined,
) {
  if (selfId && parentId === selfId) {
    throw new ROOT_ERROR('非法参数', '分类不能挂到自身下');
  }
  let currentId: string = parentId;
  for (let depth = 0; depth < maxCategoryDepth; depth += 1) {
    const [row] = await db
      .select({ id: categories.id, parentId: categories.parent_id })
      .from(categories)
      .where(eq(categories.id, currentId))
      .limit(1);
    if (!row) {
      throw new ROOT_ERROR('非法参数', '上级分类不存在');
    }
    if (selfId && row.id === selfId) {
      throw new ROOT_ERROR('非法参数', '分类不能挂到自身或其子级下');
    }
    const nextId = row.parentId;
    if (!nextId) {
      return;
    }
    currentId = nextId;
  }
  throw new ROOT_ERROR('非法参数', '分类层级过深，请检查分类数据');
}

/** 新建或编辑字典分类；编码与名称全局唯一，父级只能是其他分类。 */
export async function saveDictionaryCategory(
  input: DictionaryCategoryInput,
  operator: string,
) {
  const name = input.name.trim();
  if (!name) throw new ROOT_ERROR('非法参数', '分类名称不能为空');
  const code = normalizeCategoryCode(input.code);
  const parentId = input.parentId ?? null;
  if (parentId) {
    await assertCategoryParentValid(parentId, input.id);
  }
  const now = new Date();
  try {
    if (input.id) {
      const updated = await db
        .update(categories)
        .set({
          parent_id: parentId,
          code,
          name,
          remark: (input.remark ?? '').trim(),
          sort: input.sort,
          last_update_user_id: operator,
          last_update_timestamp: now,
        })
        .where(eq(categories.id, input.id))
        .returning({ id: categories.id });
      if (!updated.length) throw new ROOT_ERROR('非法参数', '字典分类不存在');
    } else {
      await db.insert(categories).values({
        id: randomUUID(),
        parent_id: parentId,
        code,
        name,
        remark: (input.remark ?? '').trim(),
        sort: input.sort,
        create_user_id: operator,
        create_timestamp: now,
        last_update_user_id: operator,
        last_update_timestamp: now,
      });
    }
  } catch (error) {
    let cause = error;
    if (error instanceof Error && error.cause) cause = error.cause;
    if (
      cause &&
      typeof cause === 'object' &&
      'code' in cause &&
      cause.code === '23505'
    ) {
      const constraint =
        'constraint' in cause && typeof cause.constraint === 'string'
          ? cause.constraint
          : '';
      if (constraint.includes('code')) {
        throw new ROOT_ERROR('非法参数', '分类编码已存在');
      }
      throw new ROOT_ERROR('非法参数', '分类名称已存在');
    }
    throw error;
  }
}

/** 删除分类时要求先清空子分类；分类内的字典保留为未分类。 */
export async function removeDictionaryCategory(id: string) {
  await db.transaction(async (tx) => {
    const [category] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, id))
      .for('update');
    if (!category) throw new ROOT_ERROR('非法参数', '字典分类不存在');
    const [children] = await tx
      .select({ value: count() })
      .from(categories)
      .where(eq(categories.parent_id, id));
    if (children.value > 0) {
      throw new ROOT_ERROR('非法参数', '请先删除该分类下的子分类');
    }
    await tx.delete(categoryMembers).where(eq(categoryMembers.category_id, id));
    await tx.delete(categories).where(eq(categories.id, id));
  });
}

/** 保存类型；code 在编辑时必须与原值一致，事务提交后删除业务选项缓存。 */
export async function saveDictionary(input: DictionaryInput, operator: string) {
  const code = input.code.trim();
  const name = input.name.trim();
  if (!name || !/^[a-z][a-z0-9_]*$/.test(code)) {
    throw new ROOT_ERROR(
      '非法参数',
      '名称不能为空，编码需以小写字母开头且仅含小写字母、数字和下划线',
    );
  }
  const now = new Date();
  const dictionaryId = input.id ?? randomUUID();
  try {
    await db.transaction(async (tx) => {
      const data = {
        name,
        code,
        enabled: input.enabled,
        remark: input.remark.trim(),
        last_update_user_id: operator,
        last_update_timestamp: now,
      };
      if (input.id) {
        const current = await lockDictionaryForWrite(tx, input.id);
        if (current.code !== code) {
          throw new ROOT_ERROR('字典编码不能修改');
        }
        await tx.update(types).set(data).where(eq(types.id, input.id));
      } else {
        await tx.insert(types).values({
          ...data,
          id: dictionaryId,
          create_user_id: operator,
          create_timestamp: now,
        });
      }
      if (input.categoryId) {
        const [category] = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.id, input.categoryId))
          .limit(1);
        if (!category) throw new ROOT_ERROR('非法参数', '字典分类不存在');
        await tx
          .insert(categoryMembers)
          .values({
            dictionary_id: dictionaryId,
            category_id: category.id,
            create_user_id: operator,
            create_timestamp: now,
            last_update_user_id: operator,
            last_update_timestamp: now,
          })
          .onConflictDoUpdate({
            target: categoryMembers.dictionary_id,
            set: {
              category_id: category.id,
              last_update_user_id: operator,
              last_update_timestamp: now,
            },
          });
      } else if (input.categoryId === null || !input.id) {
        await tx
          .delete(categoryMembers)
          .where(eq(categoryMembers.dictionary_id, dictionaryId));
      }
    });
  } catch (error) {
    throwWriteError(error);
  }
  if (input.id) {
    const [old] = await db
      .select({ code: types.code })
      .from(types)
      .where(eq(types.id, input.id))
      .limit(1);
    if (old) await optionsCache.del(old.code);
  }
  await optionsCache.del(code);
}

/** 含字典项时拒绝删除类型，避免误删业务正在引用的选项。 */
export async function removeDictionary(id: string) {
  const code = await db.transaction(async (tx) => {
    const row = await lockDictionaryForWrite(tx, id);
    const [existing] = await tx
      .select({ id: items.id })
      .from(items)
      .where(eq(items.dictionary_id, id))
      .limit(1);
    if (existing) {
      throw new ROOT_ERROR('请先删除该字典下的字典项');
    }
    await tx
      .delete(categoryMembers)
      .where(eq(categoryMembers.dictionary_id, id));
    await tx.delete(types).where(eq(types.id, id));
    return row.code;
  });
  await optionsCache.del(code);
}

/** 将数据库字段映射为管理接口中的字典项。 */
function itemInfo(row: typeof items.$inferSelect): DictionaryItemInfo {
  return {
    id: row.id,
    dictionaryId: row.dictionary_id,
    label: row.label,
    value: row.value,
    tagType: row.tag_type as DictionaryTagType,
    isDefault: row.is_default,
    sort: row.sort,
    enabled: row.enabled,
    remark: row.remark,
  };
}

/** 校验回显样式属于白名单枚举。 */
function assertTagType(tagType: DictionaryTagType) {
  if (!dictionaryTagTypes.includes(tagType)) {
    throw new ROOT_ERROR('非法参数', '回显样式不在支持的颜色范围内');
  }
}

/** 查询某类型的字典项，管理端可查看停用项。 */
export async function listDictionaryItems(
  dictionaryId: string,
  query: DictionaryQuery,
) {
  const page = pageRange(query.limit);
  const filters = [eq(items.dictionary_id, dictionaryId)];
  const search = query.search?.trim();
  if (search) {
    const condition = or(
      ilike(items.label, `%${search}%`),
      ilike(items.value, `%${search}%`),
    );
    if (condition) {
      filters.push(condition);
    }
  }
  if (query.enabled !== undefined) {
    filters.push(eq(items.enabled, query.enabled));
  }
  const where = and(...filters);
  const [rows, totals] = await Promise.all([
    db
      .select()
      .from(items)
      .where(where)
      .orderBy(asc(items.sort), asc(items.create_timestamp), asc(items.id))
      .offset(page.offset)
      .limit(page.size),
    db.select({ value: count() }).from(items).where(where),
  ]);
  return { list: rows.map(itemInfo), count: totals[0].value };
}

/** 保存字典项；唯一值由数据库约束保护，禁止跨类型移动。 */
export async function saveDictionaryItem(
  input: DictionaryItemInput,
  operator: string,
) {
  const label = input.label.trim();
  const value = input.value.trim();
  if (!label || !value) {
    throw new ROOT_ERROR('非法参数', '标签和值不能为空');
  }
  assertTagType(input.tagType);
  let code: string;
  try {
    code = await db.transaction(async (tx) => {
      const parent = await lockDictionaryForWrite(tx, input.dictionaryId);
      const now = new Date();
      const data = {
        label,
        value,
        tag_type: input.tagType,
        is_default: input.isDefault,
        sort: input.sort,
        enabled: input.enabled,
        remark: input.remark.trim(),
        last_update_user_id: operator,
        last_update_timestamp: now,
      };
      if (input.id) {
        const updated = await tx
          .update(items)
          .set(data)
          .where(
            and(eq(items.id, input.id), eq(items.dictionary_id, parent.id)),
          )
          .returning({ id: items.id });
        if (!updated.length) {
          throw new ROOT_ERROR('字典项不存在');
        }
      } else {
        await tx.insert(items).values({
          ...data,
          id: randomUUID(),
          dictionary_id: parent.id,
          create_user_id: operator,
          create_timestamp: now,
        });
      }
      // 默认项在同一字典类型下互斥；设为默认时清除其他项的标记。
      if (input.isDefault) {
        await tx
          .update(items)
          .set({ is_default: false })
          .where(
            and(
              eq(items.dictionary_id, parent.id),
              input.id ? ne(items.id, input.id) : undefined,
            ),
          );
      }
      return parent.code;
    });
  } catch (error) {
    throwWriteError(error);
  }
  await optionsCache.del(code);
}

/** 删除指定类型下的字典项并使业务读取缓存失效。 */
export async function removeDictionaryItem(dictionaryId: string, id: string) {
  const code = await db.transaction(async (tx) => {
    const parent = await lockDictionaryForWrite(tx, dictionaryId);
    const removed = await tx
      .delete(items)
      .where(and(eq(items.dictionary_id, dictionaryId), eq(items.id, id)))
      .returning({ id: items.id });
    if (!removed.length) {
      throw new ROOT_ERROR('字典项不存在');
    }
    return parent.code;
  });
  await optionsCache.del(code);
}

/** 按稳定编码读取启用项；类型停用或不存在时返回空数组，业务无需管理权限。 */
export async function dictionaryOptions(
  code: string,
): Promise<DictionaryOption[]> {
  return await optionsCache.wrap(code, async () => {
    const rows = await db
      .select({
        label: items.label,
        value: items.value,
        tagType: items.tag_type,
        isDefault: items.is_default,
      })
      .from(items)
      .innerJoin(types, eq(items.dictionary_id, types.id))
      .where(
        and(
          eq(types.code, code),
          eq(types.enabled, true),
          eq(items.enabled, true),
        ),
      )
      .orderBy(asc(items.sort), asc(items.create_timestamp), asc(items.id));
    return rows.map((row) => ({
      label: row.label,
      value: row.value,
      tagType: row.tagType as DictionaryTagType,
      isDefault: row.isDefault,
    }));
  });
}
