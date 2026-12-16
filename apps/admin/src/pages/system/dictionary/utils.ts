import type { SchemaFormColumn, TableRow } from '@repo/ui';
import type {
  DictionaryCategoryInfo,
  DictionaryInfo,
  DictionaryQuery,
  DictionaryTagType,
} from '@/types';

/** 字典类型与字典项共用的搜索表单；状态筛选以字符串提交，转换为接口布尔值时使用 dictionaryQuery。 */
export type DictionarySearchForm = {
  search?: string;
  enabled?: string;
};

/** 字典类型和字典项共用关键词与启停筛选列。 */
export const dictionarySearchColumns: SchemaFormColumn<DictionarySearchForm>[] =
  [
    {
      dataIndex: 'search',
      title: '关键词',
      valueType: 'text',
      fieldProps: { clearable: true, placeholder: '名称 / 编码 / 标签 / 值' },
    },
    {
      dataIndex: 'enabled',
      title: '状态',
      valueType: 'select',
      valueEnum: { true: '启用', false: '停用' },
      fieldProps: { clearable: true, placeholder: '全部状态' },
    },
  ];

/** 将表单状态选项转换为接口布尔值，空选项不参与筛选。 */
export function dictionaryQuery(form: DictionarySearchForm): DictionaryQuery {
  const query: DictionaryQuery = { search: form.search };
  if (form.enabled === 'true') {
    query.enabled = true;
  } else if (form.enabled === 'false') {
    query.enabled = false;
  }
  return query;
}

/** 字典类型编码与分类编码共用校验规则：小写字母开头，仅含小写字母、数字和下划线。 */
export const DICTIONARY_CODE_PATTERN = /^[a-z][a-z0-9_]*$/;

/** 回显样式枚举值对应的 el-tag type 与中文标签；集中维护避免前后端散落。 */
export const tagTypeMeta: Record<
  DictionaryTagType,
  { elType: 'info' | 'primary' | 'success' | 'warning' | 'danger'; label: string }
> = {
  default: { elType: 'info', label: '默认' },
  blue: { elType: 'primary', label: '蓝色' },
  green: { elType: 'success', label: '绿色' },
  orange: { elType: 'warning', label: '橙色' },
  red: { elType: 'danger', label: '红色' },
};

/** 回显样式下拉选项，顺序与 tagTypeMeta 保持一致。 */
export const tagTypeOptions = (
  Object.entries(tagTypeMeta) as [
    DictionaryTagType,
    (typeof tagTypeMeta)[DictionaryTagType],
  ][]
).map(([value, meta]) => ({ value, label: meta.label }));

/** 左侧层级树节点；分类节点携带完整分类数据，字典节点携带字典数据供快捷编辑。 */
export interface DictionaryTreeNode {
  id: string;
  name: string;
  code?: string;
  type: 'category' | 'dictionary';
  /** 分类节点下的可见直接下级数量，用于树上的数量徽标。 */
  children: number;
  depth: number;
  expanded: boolean;
  category?: DictionaryCategoryInfo;
  dictionary?: DictionaryInfo;
}

/** 分类下拉选项。 */
export interface DictionarySelectOption {
  value: string;
  label: string;
}

/**
 * 按父分类将扁平分类分组，保持接口返回的排序顺序。
 * 父级缺失或指向自身的分类归为顶级，避免脏数据让分类从树中消失。
 */
export function groupCategoriesByParent(
  categories: DictionaryCategoryInfo[],
): Map<string | null, DictionaryCategoryInfo[]> {
  const ids = new Set(categories.map((category) => category.id));
  const groups = new Map<string | null, DictionaryCategoryInfo[]>();
  for (const category of categories) {
    const rawParentId = category.parentId;
    const parentId =
      rawParentId && rawParentId !== category.id && ids.has(rawParentId)
        ? rawParentId
        : null;
    const siblings = groups.get(parentId);
    if (siblings) {
      siblings.push(category);
    } else {
      groups.set(parentId, [category]);
    }
  }
  return groups;
}

/**
 * 将扁平分类展开为深度优先的层级列表，供下拉缩进与上级分类校验复用。
 * 环形引用中的分类会在兜底遍历时作为顶级节点输出一次，保证不丢数据也不死循环。
 */
export function flattenCategoryTree(
  categories: DictionaryCategoryInfo[],
): { category: DictionaryCategoryInfo; depth: number }[] {
  const groups = groupCategoriesByParent(categories);
  const visited = new Set<string>();
  const result: { category: DictionaryCategoryInfo; depth: number }[] = [];
  const visit = (category: DictionaryCategoryInfo, depth: number) => {
    if (visited.has(category.id)) {
      return;
    }
    visited.add(category.id);
    result.push({ category, depth });
    for (const child of groups.get(category.id) ?? []) {
      visit(child, depth + 1);
    }
  };
  for (const category of groups.get(null) ?? []) {
    visit(category, 0);
  }
  for (const category of categories) {
    if (!visited.has(category.id)) {
      visit(category, 0);
    }
  }
  return result;
}

/** 生成带层级缩进的分类下拉选项，可按排除集合过滤不可选节点。 */
export function categorySelectOptions(
  categories: DictionaryCategoryInfo[],
  excludeIds?: ReadonlySet<string>,
): DictionarySelectOption[] {
  return flattenCategoryTree(categories)
    .filter(({ category }) => !excludeIds?.has(category.id))
    .map(({ category, depth }) => ({
      value: category.id,
      label: `${'　'.repeat(depth)}${category.name}`,
    }));
}

/** 触发浏览器下载 Blob 文件，并在下载后释放临时地址。 */
export function downloadBlob(data: Blob, filename: string): void {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** 字典项表格列定义；顺序与 ui.html 原型保持一致。 */
export const itemRows: TableRow[] = [
  { label: '排序', value: 'sort', width: 70 },
  { label: '字典标签', value: 'label', slot: 'label', minWidth: 140 },
  { label: '字典值', value: 'value', slot: 'value', minWidth: 140 },
  { label: '是否默认', value: 'isDefault', slot: 'isDefault', width: 100 },
  { label: '状态', value: 'enabled', slot: 'enabled', width: 90 },
  { label: '备注', value: 'remark', minWidth: 160 },
  {
    label: '操作',
    value: 'actions',
    slot: 'actions',
    width: 130,
    fixed: 'right',
  },
];
