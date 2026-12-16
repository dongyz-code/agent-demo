import {
  boolean,
  index,
  integer,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { baseCols, varchar255 } from '../declaration/common-columns.js';
import { pgTable } from '../declaration/declaration.js';

/** 字典类型；编码创建后固定，供业务代码稳定引用。 */
export const dictionary = pgTable(
  'dictionary',
  {
    id: varchar255('id').primaryKey(),
    code: varchar255('code').notNull(),
    name: varchar255('name').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    remark: text('remark').notNull().default(''),
    ...baseCols(),
  },
  (table) => [uniqueIndex('dictionary_code_unique').on(table.code)],
);

/** 字典分类可嵌套形成多级层级，用于后台按业务域组织字典类型。 */
export const dictionary_category = pgTable(
  'dictionary_category',
  {
    id: varchar255('id').primaryKey(),
    /** 父分类 id；顶级分类为 NULL。 */
    parent_id: varchar255('parent_id'),
    /** 展示用编码，可为空；非空时全局唯一。 */
    code: varchar255('code'),
    name: varchar255('name').notNull(),
    remark: text('remark').notNull().default(''),
    sort: integer('sort').notNull().default(0),
    ...baseCols(),
  },
  (table) => [
    uniqueIndex('dictionary_category_name_unique').on(table.name),
    uniqueIndex('dictionary_category_code_unique').on(table.code),
    index('dictionary_category_parent_idx').on(table.parent_id),
  ],
);

/** 一个字典最多属于一个分类；没有关联记录表示未分类。 */
export const dictionary_category_member = pgTable(
  'dictionary_category_member',
  {
    dictionary_id: varchar255('dictionary_id').notNull(),
    category_id: varchar255('category_id').notNull(),
    ...baseCols(),
  },
  (table) => [
    uniqueIndex('dictionary_category_member_dictionary_unique').on(
      table.dictionary_id,
    ),
    index('dictionary_category_member_category_idx').on(table.category_id),
  ],
);

/** 字典项只保存字符串值，顺序由 sort 和创建时间共同确定。 */
export const dictionary_item = pgTable(
  'dictionary_item',
  {
    id: varchar255('id').primaryKey(),
    dictionary_id: varchar255('dictionary_id').notNull(),
    label: varchar255('label').notNull(),
    value: varchar255('value').notNull(),
    /** 回显样式枚举，见 DictionaryTagType；历史数据统一为 default。 */
    tag_type: varchar255('tag_type').notNull().default('default'),
    /** 是否默认项；同一字典类型下由写入流程保证至多一项。 */
    is_default: boolean('is_default').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
    remark: text('remark').notNull().default(''),
    ...baseCols(),
  },
  (table) => [
    uniqueIndex('dictionary_item_value_unique').on(
      table.dictionary_id,
      table.value,
    ),
    index('dictionary_item_order_idx').on(table.dictionary_id, table.sort),
  ],
);
