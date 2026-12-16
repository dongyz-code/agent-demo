import type { ApiMultAction } from '../../common/index.js';

/** 字典项回显样式；前端映射为 el-tag 颜色（蓝=primary、绿=success、橙=warning、红=danger）。 */
export type DictionaryTagType = 'default' | 'blue' | 'green' | 'orange' | 'red';

/** 字典类型，code 为业务读取使用的稳定编码。 */
export interface DictionaryInfo {
  id: string;
  code: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  /** 该字典类型下的字典项数量，供层级树与卡片展示。 */
  itemCount: number;
  enabled: boolean;
  remark: string;
}

/** 字典分类，可嵌套形成多级层级，用于按业务域组织字典类型。 */
export interface DictionaryCategoryInfo {
  id: string;
  /** 父分类 id；顶级分类为 null。 */
  parentId: string | null;
  /** 展示用编码，可为空；非空时全局唯一。 */
  code: string | null;
  name: string;
  remark: string;
  sort: number;
}

/** 新建时省略 id；parentId/code 留空表示顶级与无编码。 */
export interface DictionaryCategoryInput {
  id?: string;
  parentId?: string | null;
  code?: string | null;
  name: string;
  remark?: string;
  sort: number;
}

/** 字典项；value 始终为字符串，sort 越小越靠前。 */
export interface DictionaryItemInfo {
  id: string;
  dictionaryId: string;
  label: string;
  value: string;
  /** 回显样式，业务渲染彩色标签时使用。 */
  tagType: DictionaryTagType;
  /** 是否默认项；同一字典类型下至多一项为默认。 */
  isDefault: boolean;
  sort: number;
  enabled: boolean;
  remark: string;
}

/** 新建时省略 id，编辑时提交完整表单，类型编码与只读统计不能修改。 */
export type DictionaryInput = Omit<
  DictionaryInfo,
  'id' | 'categoryName' | 'categoryId' | 'itemCount'
> & { id?: string; categoryId?: string | null };
/** 字典项编辑不能改变所属类型。 */
export type DictionaryItemInput = Omit<DictionaryItemInfo, 'id'> & {
  id?: string;
};

/** 管理列表筛选和半开分页区间，单页最多 100 条。 */
export interface DictionaryQuery {
  search?: string;
  enabled?: boolean;
  categoryId?: string;
  limit?: number[];
}

/** 下拉框等业务场景使用的启用项，样式与默认标记供业务渲染与预选。 */
export interface DictionaryOption {
  label: string;
  value: string;
  tagType?: DictionaryTagType;
  isDefault?: boolean;
}

/** 管理端层级树使用的字典类型，附字典项数量徽标。 */
export type DictionaryTreeInfo = DictionaryInfo;

/** 字典类型、字典项管理与业务选项读取契约。 */
export type DictionaryAction = ApiMultAction<{
  tree: {
    req: Record<string, never>;
    resp: {
      categories: DictionaryCategoryInfo[];
      dictionaries: DictionaryTreeInfo[];
    };
  };
  list: {
    req: DictionaryQuery;
    resp: { list: DictionaryInfo[]; count: number };
  };
  'category-list': {
    req: Record<string, never>;
    resp: DictionaryCategoryInfo[];
  };
  'category-save': {
    req: DictionaryCategoryInput;
    resp: 'ok';
  };
  'category-remove': { req: { id: string }; resp: 'ok' };
  'category-assign': {
    req: { dictionaryId: string; categoryId?: string };
    resp: 'ok';
  };
  save: { req: DictionaryInput; resp: 'ok' };
  remove: { req: { id: string }; resp: 'ok' };
  items: {
    req: DictionaryQuery & { dictionaryId: string };
    resp: { list: DictionaryItemInfo[]; count: number };
  };
  'item-save': { req: DictionaryItemInput; resp: 'ok' };
  'item-remove': { req: { id: string; dictionaryId: string }; resp: 'ok' };
  import: {
    method: 'POST';
    body: FormData;
    query: { dictionaryId: string };
    resp: { created: number; updated: number; deleted: number; rows: number };
  };
  export: {
    method: 'GET';
    req: { dictionaryId: string };
    resp: ArrayBuffer;
  };
  options: { req: { code: string }; resp: DictionaryOption[] };
}>;
