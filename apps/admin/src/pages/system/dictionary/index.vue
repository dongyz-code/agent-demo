<template>
  <section class="flex min-h-full flex-col gap-3">
    <div class="rounded bg-white p-4 shadow">
      <v-schema-form
        v-model="searchForm"
        mode="search"
        :columns="dictionarySearchColumns"
        :layout="{ labelWidth: '72px' }"
        @submit="handleSearchSubmit"
        @reset="resetSearch"
      />
    </div>

    <div
      class="dictionary-workbench grid min-h-[560px] flex-1 overflow-hidden rounded bg-white shadow lg:grid-cols-[300px_minmax(0,1fr)]"
    >
      <aside class="flex min-w-0 flex-col bg-gray-50/70 lg:border-r">
        <div class="border-b border-gray-200 bg-white px-4 py-3">
          <div class="flex items-center justify-between gap-2">
            <strong>字典分类</strong>
            <el-button
              v-if="canRefreshCache"
              link
              type="primary"
              size="small"
              :loading="refreshing"
              @click="refreshPage"
            >
              <lucide-refresh-cw v-if="!refreshing" class="mr-1 size-3.5" />
              刷新缓存
            </el-button>
          </div>
          <el-select
            v-model="categoryFilter"
            class="mt-4 w-full lg:hidden"
            aria-label="筛选字典分类"
            @change="handleCategorySelectChange"
          >
            <el-option label="全部分类" value="all" />
            <el-option
              v-for="option in categoryOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </div>

        <div class="border-b border-gray-100 px-3 py-3">
          <el-input
            v-model="treeKeyword"
            class="w-full"
            clearable
            placeholder="搜索分类、类型名称或编码"
            :prefix-icon="LucideSearch"
            @input="handleTreeSearch"
          />
        </div>

        <div
          class="flex items-center justify-between border-b border-gray-100 bg-white px-4 py-2"
        >
          <div class="flex items-center gap-1">
            <el-button link size="small" @click="expandAll">全部展开</el-button>
            <el-button link size="small" @click="collapseAll">
              全部折叠
            </el-button>
          </div>
          <span class="text-xs text-gray-500">
            分类 {{ categories.length }} · 字典 {{ dictionaryTotal }}
          </span>
        </div>

        <nav
          v-if="treeNodes.length"
          class="min-h-0 flex-1 overflow-y-auto p-2"
          aria-label="字典层级树"
        >
          <div
            v-for="node in treeNodes"
            :key="node.id"
            class="dictionary-node-item"
          >
            <div
              class="dictionary-node"
              :class="{
                'is-active': isActiveNode(node),
                'is-category': node.type === 'category',
              }"
              :style="{ paddingLeft: `${6 + node.depth * 16}px` }"
            >
              <button
                v-if="node.type === 'category'"
                type="button"
                class="dictionary-node-chevron"
                :aria-expanded="node.expanded"
                :aria-label="`${node.expanded ? '收起' : '展开'}${node.name}`"
                @click="toggleCategory(node.id)"
              >
                <lucide-chevron-right
                  class="size-3.5 transition-transform"
                  :class="{ 'rotate-90': node.expanded }"
                />
              </button>
              <span v-else class="dictionary-node-chevron" aria-hidden="true" />
              <button
                type="button"
                class="dictionary-node-main"
                :aria-current="isActiveNode(node) ? 'true' : undefined"
                @click="selectNode(node)"
              >
                <component
                  :is="
                    node.type === 'category'
                      ? LucideFolderClosed
                      : LucideBookOpenText
                  "
                  class="size-4 shrink-0"
                  :class="
                    node.type === 'category' ? 'text-warning' : 'text-primary'
                  "
                />
                <span class="min-w-0 flex-1 text-left">
                  <span class="block truncate text-sm">{{ node.name }}</span>
                  <span
                    v-if="node.code"
                    class="mt-0.5 block truncate font-mono text-xs text-gray-400"
                  >
                    {{ node.code }}
                  </span>
                </span>
                <span
                  v-if="node.type === 'category'"
                  class="dictionary-node-count"
                >
                  {{ node.children }}
                </span>
              </button>
              <span class="dictionary-node-actions">
                <el-button
                  v-if="canEdit && node.type === 'category'"
                  link
                  aria-label="在此分类下新增节点"
                  @click="nodeDialog?.openCreate(node.id)"
                >
                  <lucide-plus class="size-3.5" />
                </el-button>
                <el-button
                  v-if="canEdit"
                  link
                  aria-label="编辑节点"
                  @click="openNodeEditor(node)"
                >
                  <lucide-pencil class="size-3.5" />
                </el-button>
                <el-button
                  v-if="
                    canDelete && node.type === 'dictionary' && node.dictionary
                  "
                  link
                  type="danger"
                  aria-label="删除字典"
                  @click="removeDictionary(node.dictionary)"
                >
                  <lucide-trash-2 class="size-3.5" />
                </el-button>
                <el-button
                  v-if="canDelete && node.type === 'category'"
                  link
                  type="danger"
                  aria-label="删除分类"
                  @click="removeCategory(node.id, node.name)"
                >
                  <lucide-trash-2 class="size-3.5" />
                </el-button>
              </span>
            </div>
          </div>
        </nav>

        <div
          v-else
          class="flex flex-1 items-center justify-center px-6 text-center"
        >
          <el-empty :description="treeEmptyText" />
        </div>

        <div
          class="hidden items-center justify-between border-t border-gray-100 bg-white px-4 py-2 text-xs text-gray-500 lg:flex"
        >
          <span>点击分类切换，悬停操作</span>
          <span>黄色为分类，蓝色为类型</span>
        </div>

        <page-component
          class="dictionary-pagination shrink-0 border-t border-gray-100 bg-white px-2"
          @update:model-value="loadDictionaries()"
        />
      </aside>

      <main class="min-w-0 border-t border-gray-100 lg:border-t-0">
        <nav
          v-if="selectedDictionary || categoryFilter !== 'all'"
          class="border-b border-gray-100 px-5 py-3 md:px-6"
          aria-label="字典层级路径"
        >
          <ol class="flex flex-wrap items-center gap-1 text-sm text-gray-600">
            <li>
              <button
                type="button"
                class="text-primary"
                @click="selectCategory('all')"
              >
                字典管理
              </button>
            </li>
            <li aria-hidden="true" class="text-gray-300">/</li>
            <li>
              <span>
                {{
                  selectedDictionary
                    ? selectedDictionary.categoryName || '未分类'
                    : selectedCategoryName
                }}
              </span>
            </li>
            <template v-if="selectedDictionary">
              <li aria-hidden="true" class="text-gray-300">/</li>
              <li class="font-medium text-gray-900">
                {{ selectedDictionary.name }}
              </li>
            </template>
          </ol>
        </nav>

        <section
          v-if="!selectedDictionary"
          v-loading="loading"
          class="flex min-h-[420px] flex-col gap-4 p-5 md:p-6"
        >
          <el-alert
            v-if="failed"
            title="字典加载失败，请重新查询。"
            type="error"
            :closable="false"
          />

          <div
            class="flex flex-col justify-between gap-4 rounded border border-gray-200 bg-gray-50 p-4 sm:flex-row sm:items-center"
          >
            <div class="min-w-0">
              <h2 class="text-lg font-semibold text-gray-900">
                {{ selectedCategoryName }}
              </h2>
              <div
                class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600"
              >
                <span>
                  子分类：
                  <strong class="text-gray-900">
                    {{ visibleChildCategories.length }}
                  </strong>
                </span>
                <span>
                  字典类型：
                  <strong class="text-gray-900">
                    {{ visibleDictionaries.length }}
                  </strong>
                </span>
                <span>
                  查询总数：
                  <strong class="text-gray-900">{{ dictionaryTotal }}</strong>
                </span>
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <el-button v-if="canEdit" type="primary" @click="openCreateNode">
                <lucide-plus class="mr-1.5 size-4" />
                新增节点
              </el-button>
            </div>
          </div>

          <div
            v-if="
              visibleChildCategories.length || visibleDictionaries.length
            "
            class="grid gap-4 md:grid-cols-2 2xl:grid-cols-3"
          >
            <button
              v-for="category in visibleChildCategories"
              :key="category.id"
              type="button"
              class="dictionary-card group"
              @click="selectCategory(category.id)"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 items-center gap-3">
                  <span
                    class="dictionary-card-icon dictionary-card-icon--category"
                  >
                    <lucide-folder-closed class="size-5" />
                  </span>
                  <span class="min-w-0 text-left">
                    <span
                      class="block truncate text-sm font-semibold text-gray-900"
                    >
                      {{ category.name }}
                    </span>
                    <span
                      v-if="category.code"
                      class="mt-1 block truncate font-mono text-xs text-gray-500"
                    >
                      {{ category.code }}
                    </span>
                  </span>
                </div>
                <span
                  class="shrink-0 rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-600"
                >
                  分类目录
                </span>
              </div>
              <p
                class="mt-3 line-clamp-2 min-h-10 text-left text-sm text-gray-600"
              >
                {{ category.remark || '暂无描述备注' }}
              </p>
              <span
                class="mt-3 flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-500"
              >
                查看下级节点
                <lucide-chevron-right
                  class="size-4 transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </button>

            <button
              v-for="dictionary in visibleDictionaries"
              :key="dictionary.id"
              type="button"
              class="dictionary-card group"
              @click="selectDictionary(dictionary.id)"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 items-center gap-3">
                  <span class="dictionary-card-icon">
                    <lucide-book-open-text class="size-5" />
                  </span>
                  <span class="min-w-0 text-left">
                    <span class="flex items-center gap-2">
                      <span
                        class="truncate text-sm font-semibold text-gray-900"
                      >
                        {{ dictionary.name }}
                      </span>
                      <span
                        v-if="!dictionary.enabled"
                        class="text-xs text-gray-400"
                      >
                        停用
                      </span>
                    </span>
                    <span
                      class="mt-1 block truncate font-mono text-xs text-gray-500"
                    >
                      {{ dictionary.code }}
                    </span>
                  </span>
                </div>
                <span
                  class="shrink-0 rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-600"
                >
                  字典类型
                </span>
              </div>
              <p
                class="mt-3 line-clamp-2 min-h-10 text-left text-sm text-gray-600"
              >
                {{ dictionary.remark || '暂无描述备注' }}
              </p>
              <span
                class="mt-3 flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-500"
              >
                进入查看
                <lucide-chevron-right
                  class="size-4 transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </button>
          </div>

          <div
            v-else-if="!loading && !failed"
            class="flex flex-col items-center rounded border border-dashed border-gray-300 px-6 py-12 text-center"
          >
            <lucide-folder-search class="size-10 text-gray-300" />
            <p class="mt-4 text-sm font-medium text-gray-700">
              {{ dictionaryEmptyText }}
            </p>
            <el-button
              v-if="hasActiveFilter"
              link
              type="primary"
              class="mt-2"
              @click="resetSearch"
            >
              清除筛选
            </el-button>
          </div>
        </section>

        <dictionary-items-panel
          v-else
          :key="selectedDictionary.id"
          :dictionary="selectedDictionary"
          :can-edit="canEdit"
          :can-delete="canDelete"
          @edit-dictionary="openDictionaryEditor(selectedDictionary)"
          @remove-dictionary="removeDictionary(selectedDictionary)"
        />
      </main>
    </div>

    <dictionary-node-dialog
      ref="nodeDialog"
      :categories="categories"
      @saved="handleNodeSaved"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useMediaQuery } from '@vueuse/core';
import { ElAlert, ElButton, ElEmpty, ElOption, ElSelect } from 'element-plus';
import { VSchemaForm, usePage } from '@repo/ui';
import { useStore } from '@/models';
import { api, confirm, notify } from '@/utils';
import DictionaryItemsPanel from './components/DictionaryItemsPanel.vue';
import DictionaryNodeDialog from './components/DictionaryNodeDialog.vue';
import {
  categorySelectOptions,
  dictionaryQuery,
  dictionarySearchColumns,
  groupCategoriesByParent,
} from './utils';
import LucideBookOpenText from '~icons/lucide/book-open-text';
import LucideChevronRight from '~icons/lucide/chevron-right';
import LucideFolderClosed from '~icons/lucide/folder-closed';
import LucideFolderSearch from '~icons/lucide/folder-search';
import LucidePencil from '~icons/lucide/pencil';
import LucidePlus from '~icons/lucide/plus';
import LucideRefreshCw from '~icons/lucide/refresh-cw';
import LucideSearch from '~icons/lucide/search';
import LucideTrash2 from '~icons/lucide/trash-2';
import type {
  DictionaryCategoryInfo,
  DictionaryInfo,
  DictionaryQuery,
} from '@/types';
import type { DictionarySearchForm, DictionaryTreeNode } from './utils';

const store = useStore();
const canEdit = computed(() => store.hasPermission('actions.dictionary.edit'));
const canDelete = computed(() =>
  store.hasPermission('actions.dictionary.delete'),
);
const canRefreshCache = computed(() =>
  store.hasPermission('actions.cache.clear'),
);
const nodeDialog = ref<InstanceType<typeof DictionaryNodeDialog>>();
const searchForm = ref<DictionarySearchForm>({});
const dictionaries = ref<DictionaryInfo[]>([]);
const categories = ref<DictionaryCategoryInfo[]>([]);
const categoryFilter = ref('all');
const selectedId = ref<string>();
const dictionaryTotal = ref(0);
const loading = ref(false);
const failed = ref(false);
const refreshing = ref(false);
const treeKeyword = ref('');
const expandedCategoryIds = ref(new Set<string>());
const { pageComponent, pageRange, setPageData } = usePage({
  page: { size: 20, layout: ['slot', 'prev', 'pager', 'next'], pagerCount: 5 },
});
const compact = useMediaQuery('(max-width: 640px)');

const selectedDictionary = computed(() =>
  dictionaries.value.find((item) => item.id === selectedId.value),
);
const selectedCategory = computed(() =>
  categories.value.find((category) => category.id === categoryFilter.value),
);
const selectedCategoryName = computed(() => {
  if (categoryFilter.value === 'all') {
    return '全部分类';
  }
  return selectedCategory.value?.name ?? '分类已删除';
});
const categoryGroups = computed(() =>
  groupCategoriesByParent(categories.value),
);
const categoryOptions = computed(() => categorySelectOptions(categories.value));
const visibleDictionaries = computed(() => {
  const keyword = treeKeyword.value.trim().toLowerCase();
  if (!keyword) {
    return dictionaries.value;
  }
  return dictionaries.value.filter(
    (dictionary) =>
      dictionary.name.toLowerCase().includes(keyword) ||
      dictionary.code.toLowerCase().includes(keyword),
  );
});
const visibleCategoryIds = computed(() => {
  const keyword = treeKeyword.value.trim().toLowerCase();
  if (!keyword) {
    return new Set(categories.value.map((category) => category.id));
  }
  const byId = new Map(
    categories.value.map((category) => [category.id, category]),
  );
  const visible = new Set<string>();
  const markAncestors = (categoryId: string | null) => {
    let currentId = categoryId;
    while (currentId && byId.has(currentId) && !visible.has(currentId)) {
      visible.add(currentId);
      currentId = byId.get(currentId)?.parentId ?? null;
    }
  };
  for (const category of categories.value) {
    const haystack = `${category.name} ${category.code ?? ''}`.toLowerCase();
    if (haystack.includes(keyword)) {
      markAncestors(category.id);
    }
  }
  for (const dictionary of visibleDictionaries.value) {
    if (dictionary.categoryId) {
      markAncestors(dictionary.categoryId);
    }
  }
  return visible;
});
const filteringDictionaries = computed(() =>
  Boolean(searchForm.value.search?.trim() || searchForm.value.enabled),
);
const visibleChildCategories = computed(() => {
  if (filteringDictionaries.value) {
    return [];
  }
  const parentId = categoryFilter.value === 'all' ? null : categoryFilter.value;
  return (categoryGroups.value.get(parentId) ?? []).filter((category) =>
    visibleCategoryIds.value.has(category.id),
  );
});
const treeNodes = computed<DictionaryTreeNode[]>(() => {
  const nodes: DictionaryTreeNode[] = [];
  const visibleCategories = visibleCategoryIds.value;
  const visibleDicts = visibleDictionaries.value;
  const visited = new Set<string>();
  const appendCategory = (category: DictionaryCategoryInfo, depth: number) => {
    if (visited.has(category.id) || !visibleCategories.has(category.id)) {
      return;
    }
    visited.add(category.id);
    const childCategories = (categoryGroups.value.get(category.id) ?? []).filter(
      (child) => visibleCategories.has(child.id),
    );
    const directDictionaries = visibleDicts.filter(
      (dictionary) => dictionary.categoryId === category.id,
    );
    const expanded = expandedCategoryIds.value.has(category.id);
    nodes.push({
      id: category.id,
      name: category.name,
      code: category.code ?? undefined,
      type: 'category',
      children: childCategories.length + directDictionaries.length,
      depth,
      expanded,
      category,
    });
    if (!expanded) {
      return;
    }
    for (const child of childCategories) {
      appendCategory(child, depth + 1);
    }
    for (const dictionary of directDictionaries) {
      nodes.push({
        id: dictionary.id,
        name: dictionary.name,
        code: dictionary.code,
        type: 'dictionary',
        children: 0,
        depth: depth + 1,
        expanded: false,
        dictionary,
      });
    }
  };
  for (const category of categoryGroups.value.get(null) ?? []) {
    appendCategory(category, 0);
  }
  /** 父级缺失或成环的分类作为根节点兜底展示，避免整棵子树从树中消失。 */
  for (const category of categories.value) {
    if (!visited.has(category.id)) {
      appendCategory(category, 0);
    }
  }
  /** 未分类字典直接挂在根层级，保证可被选中和管理。 */
  for (const dictionary of visibleDicts) {
    if (dictionary.categoryId) {
      continue;
    }
    nodes.push({
      id: dictionary.id,
      name: dictionary.name,
      code: dictionary.code,
      type: 'dictionary',
      children: 0,
      depth: 0,
      expanded: false,
      dictionary,
    });
  }
  return nodes;
});
const hasActiveFilter = computed(() => {
  if (
    treeKeyword.value.trim() ||
    categoryFilter.value !== 'all' ||
    filteringDictionaries.value
  ) {
    return true;
  }
  return false;
});
const dictionaryEmptyText = computed(() => {
  if (treeKeyword.value.trim()) {
    return '没有匹配的分类或字典类型';
  }
  if (selectedCategory.value) {
    return '当前分类下暂无子分类或字典类型';
  }
  return '暂无字典，可点击“新增节点”创建';
});
const treeEmptyText = computed(() => {
  if (treeKeyword.value.trim()) {
    return '没有匹配的分类或字典节点';
  }
  return '暂无字典节点';
});

function isActiveNode(node: DictionaryTreeNode): boolean {
  if (node.type === 'category') {
    return categoryFilter.value === node.id;
  }
  return selectedId.value === node.id;
}

function expandAll() {
  expandedCategoryIds.value = new Set(
    categories.value.map((category) => category.id),
  );
}

function collapseAll() {
  expandedCategoryIds.value = new Set();
}

/** 搜索时展开全部分类，确保匹配节点所在层级直接可见。 */
function handleTreeSearch() {
  if (treeKeyword.value.trim()) {
    expandedCategoryIds.value = new Set(
      categories.value.map((category) => category.id),
    );
  }
}

function toggleCategory(categoryId: string) {
  const expanded = new Set(expandedCategoryIds.value);
  if (expanded.has(categoryId)) {
    expanded.delete(categoryId);
  } else {
    expanded.add(categoryId);
  }
  expandedCategoryIds.value = expanded;
}

function selectNode(node: DictionaryTreeNode) {
  if (node.type === 'category') {
    selectCategory(node.id);
    return;
  }
  selectedId.value = node.id;
}

function openNodeEditor(node: DictionaryTreeNode) {
  nodeDialog.value?.openEdit(node);
}

function openDictionaryEditor(row: DictionaryInfo) {
  nodeDialog.value?.openDictionary(row);
}

function openCreateNode() {
  nodeDialog.value?.openCreate(
    categoryFilter.value === 'all' ? undefined : categoryFilter.value,
  );
}

watch(
  compact,
  (value) => {
    setPageData({
      layout: value
        ? ['prev', 'pager', 'next']
        : ['slot', 'prev', 'pager', 'next'],
    });
  },
  { immediate: true },
);

let sequence = 0;
let filter: DictionaryQuery = {};

async function loadCategories() {
  const list = await api('/sys/dictionary/category-list', {});
  categories.value = list;
  expandedCategoryIds.value = new Set(list.map((category) => category.id));
}

async function reloadAfterNodeChange(): Promise<void> {
  await loadCategories();
  if (
    categoryFilter.value !== 'all' &&
    !categories.value.some((category) => category.id === categoryFilter.value)
  ) {
    categoryFilter.value = 'all';
  }
  await loadDictionaries(true);
}

async function handleNodeSaved(): Promise<void> {
  try {
    await reloadAfterNodeChange();
  } catch {
    /** 请求层已统一提示错误。 */
  }
}

function selectCategory(categoryId: string) {
  selectedId.value = undefined;
  if (categoryFilter.value === categoryId) {
    return;
  }
  categoryFilter.value = categoryId;
  void loadDictionaries(true);
}

/** 移动端下拉切换分类：显式同步筛选值后重新查询，避免依赖 v-model 与 change 的触发顺序。 */
function handleCategorySelectChange(categoryId: string) {
  categoryFilter.value = categoryId;
  selectedId.value = undefined;
  void loadDictionaries(true);
}

function selectDictionary(dictionaryId: string) {
  selectedId.value = dictionaryId;
}

function handleSearchSubmit() {
  void loadDictionaries(true);
}

/** 刷新字典读缓存并重新拉取页面数据，避免跨端读到旧选项。 */
async function refreshPage(): Promise<void> {
  if (refreshing.value) {
    return;
  }
  refreshing.value = true;
  try {
    await api('/sys/cache/clear', { name: 'system.dictionary' });
    await loadCategories();
    await loadDictionaries(true);
    notify('success', '字典缓存已刷新');
  } catch {
    /** 请求层已统一提示错误。 */
  } finally {
    refreshing.value = false;
  }
}

async function loadDictionaries(reset = false): Promise<void> {
  if (reset) {
    filter = dictionaryQuery(searchForm.value);
    if (categoryFilter.value !== 'all') {
      filter.categoryId = categoryFilter.value;
    }
    setPageData({ current: 1 });
  }
  const current = ++sequence;
  loading.value = true;
  try {
    const result = await api('/sys/dictionary/list', {
      ...filter,
      limit: pageRange.value,
    });
    if (current !== sequence) {
      return;
    }
    dictionaries.value = result.list;
    dictionaryTotal.value = result.count;
    setPageData({ total: result.count });
    if (
      selectedId.value &&
      !result.list.some((item) => item.id === selectedId.value)
    ) {
      selectedId.value = undefined;
    }
    failed.value = false;
  } catch {
    if (current === sequence) {
      dictionaries.value = [];
      selectedId.value = undefined;
      failed.value = true;
    }
  } finally {
    if (current === sequence) {
      loading.value = false;
    }
  }
}

function resetSearch() {
  searchForm.value = {};
  treeKeyword.value = '';
  categoryFilter.value = 'all';
  selectedId.value = undefined;
  void loadDictionaries(true);
}

async function removeDictionary(row: DictionaryInfo): Promise<void> {
  await confirm({
    title: `删除字典“${row.name}”？`,
    message: '删除前需要先清空该字典下的全部明细。',
    async confirmCallback() {
      await api('/sys/dictionary/remove', { id: row.id });
      notify('success', '字典已删除');
      if (selectedId.value === row.id) {
        selectedId.value = undefined;
      }
      await loadDictionaries(true);
    },
  });
}

/** 删除分类只解除归属，字典类型和字典项保留；存在子分类时由服务端拦截。 */
async function removeCategory(id: string, name: string): Promise<void> {
  await confirm({
    title: `删除分类“${name}”？`,
    message: '分类下的字典会保留并转为未分类；存在子分类时需先删除子分类。',
    opt: { confirmButtonText: '删除分类' },
    async confirmCallback() {
      await api('/sys/dictionary/category-remove', { id });
      notify('success', '分类已删除');
      if (categoryFilter.value === id) {
        categoryFilter.value = 'all';
      }
      await reloadAfterNodeChange();
    },
  });
}

onMounted(() => {
  void loadCategories().catch(() => {
    notify('error', '字典分类加载失败，请刷新页面重试');
  });
  void loadDictionaries();
});
onBeforeUnmount(() => {
  sequence += 1;
});
</script>

<style scoped>
.dictionary-workbench {
  border: 1px solid var(--color-gray-200);
}

.dictionary-node-item + .dictionary-node-item {
  margin-top: 2px;
}

.dictionary-node {
  position: relative;
  display: flex;
  width: 100%;
  min-height: 44px;
  align-items: center;
  gap: 2px;
  border-radius: 10px;
  padding-right: 6px;
  color: var(--color-gray-600);
  font-size: 14px;
  transition:
    background-color 160ms ease-out,
    color 160ms ease-out;
}

.dictionary-node:hover {
  background: var(--color-gray-100);
  color: var(--color-gray-900);
}

.dictionary-node.is-active {
  background: var(--color-primary-white);
  color: var(--color-gray-900);
  font-weight: 500;
  box-shadow: inset 3px 0 0 var(--color-primary);
}

.dictionary-node.is-category.is-active {
  box-shadow: inset 3px 0 0 var(--color-warning);
}

.dictionary-node-chevron {
  display: inline-flex;
  width: 20px;
  height: 24px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--color-gray-400);
}

button.dictionary-node-chevron:hover {
  background: var(--color-gray-200);
  color: var(--color-gray-700);
}

.dictionary-node-main {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  color: inherit;
  font-size: inherit;
  text-align: left;
}

.dictionary-node-main:focus-visible,
button.dictionary-node-chevron:focus-visible {
  border-radius: 6px;
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.dictionary-node-count {
  display: inline-flex;
  min-width: 22px;
  justify-content: center;
  border-radius: 999px;
  background: var(--color-gray-100);
  padding: 1px 6px;
  color: var(--color-gray-600);
  font-size: 11px;
}

.dictionary-node-actions {
  display: none;
  flex-shrink: 0;
  align-items: center;
  gap: 2px;
}

.dictionary-node:hover .dictionary-node-actions,
.dictionary-node:focus-within .dictionary-node-actions {
  display: inline-flex;
}

.dictionary-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid var(--color-gray-200);
  border-radius: 4px;
  padding: 12px;
  background: white;
  text-align: left;
  transition:
    border-color 160ms ease-out,
    box-shadow 160ms ease-out;
}

.dictionary-card:hover {
  border-color: color-mix(in srgb, var(--color-primary) 40%, transparent);
  box-shadow: 0 4px 12px rgb(15 23 42 / 8%);
}

.dictionary-card:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.dictionary-card-icon {
  display: inline-flex;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  background: var(--color-primary-white);
  color: var(--color-primary);
}

.dictionary-card-icon--category {
  background: color-mix(in srgb, var(--color-warning) 12%, white);
  color: var(--color-warning);
}

.dictionary-pagination {
  height: 52px;
}

.dictionary-pagination :deep(.pagination) {
  height: 52px;
}

.dictionary-pagination :deep(.el-pagination) {
  width: 100%;
  justify-content: space-between;
  gap: 4px;
}

.dictionary-pagination :deep(.el-pagination__total) {
  margin-right: auto;
  font-size: 12px;
}

.dictionary-pagination :deep(.el-pager li) {
  min-width: 26px;
}

.dictionary-pagination :deep(.btn-prev),
.dictionary-pagination :deep(.btn-next) {
  margin: 0;
}

@media (max-width: 1023px) {
  .dictionary-workbench {
    min-height: auto;
  }
}
</style>
