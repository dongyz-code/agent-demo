import type { TableRow } from '@repo/ui';
import type { DictionaryQuery, DictionaryTagType } from '@/types';

/** 字典项搜索表单；状态筛选以字符串提交，转换为接口布尔值时使用 dictionaryQuery。 */
export type DictionarySearchForm = {
  search?: string;
  enabled?: string;
};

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

/** 字典项编码校验规则：小写字母开头，仅含小写字母、数字和下划线。 */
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
