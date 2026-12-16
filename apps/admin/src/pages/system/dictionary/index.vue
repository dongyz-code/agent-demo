<template>
  <section class="flex min-h-full flex-col gap-3">
    <div class="rounded bg-white p-4 shadow">
      <v-schema-form
        v-model="searchForm"
        mode="search"
        :columns="dictionarySearchColumns"
        :layout="{ labelWidth: '72px' }"
        @submit="loadDictionaries(true)"
        @reset="resetSearch"
      />
    </div>

    <div
      class="dictionary-workbench grid min-h-[560px] flex-1 overflow-hidden rounded bg-white shadow lg:grid-cols-[300px_minmax(0,1fr)]"
    >
      <aside class="flex min-w-0 flex-col bg-gray-50/70 lg:border-r">
        <div class="border-b border-gray-200 bg-white px-4 py-3">
          <div class="flex items-center justify-between gap-3">
            <strong>字典分类</strong>
          </div>
          <el-select
            v-model="categoryFilter"
            class="mt-4 w-full lg:hidden"
            aria-label="筛选字典分类"
            @change="selectCategory"
          >
            <el-option label="全部分类" value="all" />
            <el-option
              v-for="category in categories"
              :key="category.id"
              :label="category.name"
              :value="category.id"
            />
          </el-select>
        </div>

        <div class="border-b border-gray-100 px-3 py-3 lg:hidden">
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
            分类 {{ categories.length }} · 字典 {{ visibleDictionaryCount }} /
            {{ dictionaryTotal }}
          </span>
        </div>

        <nav
          v-if="treeNodes.length"
          class="min-h-0 flex-1 overflow-y-auto p-2"
          aria-label="字典层级树"
        >
          <button
            v-for="node in treeNodes"
            :key="node.id"
            type="button"
            class="dictionary-node"
            :class="{
              'is-active': selectedId === node.id,
              'is-category': node.type === 'category',
            }"
            :style="{ paddingLeft: `${10 + node.depth * 18}px` }"
            :aria-expanded="
              node.type === 'category' ? node.expanded : undefined
            "
            :aria-current="selectedId === node.id ? 'true' : undefined"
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
            <span v-if="node.type === 'category'" class="dictionary-node-count">
              {{ node.children }}
            </span>
            <span class="dictionary-node-actions">
              <el-button
                v-if="canEdit && node.type === 'category'"
                link
                aria-label="在此分类下新增节点"
                @click.stop="nodeDialog?.openCreate(node.id)"
              >
                <lucide-plus class="size-3.5" />
              </el-button>
              <el-button
                v-if="canEdit"
                link
                aria-label="编辑节点"
                @click.stop="openNodeEditor(node)"
              >
                <lucide-pencil class="size-3.5" />
              </el-button>
              <el-button
                v-if="canDelete && node.type === 'dictionary'"
                link
                type="danger"
                aria-label="删除字典"
                @click.stop="
                  node.dictionary && removeDictionary(node.dictionary)
                "
              >
                <lucide-trash-2 class="size-3.5" />
              </el-button>
              <el-button
                v-if="canDelete && node.type === 'category'"
                link
                type="danger"
                aria-label="删除分类"
                @click.stop="removeCategory(node.id, node.name)"
              >
                <lucide-trash-2 class="size-3.5" />
              </el-button>
            </span>
          </button>
        </nav>

        <div
          v-else
          class="flex flex-1 items-center justify-center px-6 text-center"
        >
          <el-empty description="暂无字典节点" />
        </div>

        <div
          class="hidden items-center justify-between border-t border-gray-100 bg-white px-4 py-2 text-xs text-gray-500 lg:flex"
        >
          <span>点击分类切换，悬停操作</span>
          <span>黄色为分类，蓝色为类型</span>
        </div>

        <div v-loading="loading" class="hidden">
          <el-alert
            v-if="failed"
            title="字典加载失败，请重新查询。"
            type="error"
            :closable="false"
            class="mb-3"
          />
        </div>
        <page-component
          class="dictionary-pagination shrink-0 border-t border-gray-100 bg-white px-2"
          @update:model-value="loadDictionaries()"
        />
      </aside>

      <main class="min-w-0 border-t border-gray-100 lg:border-t-0">
        <nav
          v-if="selectedDictionary || selectedCategory"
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
                  selectedDictionary?.categoryName ||
                  selectedCategory?.name ||
                  '全部分类'
                }}
              </span>
            </li>
            <li aria-hidden="true" class="text-gray-300">/</li>
            <li v-if="selectedDictionary" class="font-medium text-gray-900">
              {{ selectedDictionary.name }}
            </li>
          </ol>
        </nav>
        <section
          v-if="!selectedDictionary"
          class="flex min-h-[420px] flex-col gap-4 p-5 md:p-6"
        >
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
                  下属字典类型：
                  <strong class="text-gray-900">
                    {{ dictionaries.length }}
                  </strong>
                </span>
                <span>
                  查询结果：
                  <strong class="text-gray-900">{{ dictionaryTotal }}</strong>
                </span>
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <el-button
                v-if="canEdit"
                type="primary"
                @click="nodeDialog?.openCreate(selectedCategory?.id)"
              >
                <lucide-plus class="mr-1.5 size-4" />
                新增节点
              </el-button>
            </div>
          </div>

          <div class="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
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
            v-if="!loading && !visibleDictionaries.length"
            class="flex flex-col items-center rounded border border-dashed border-gray-300 px-6 py-12 text-center"
          >
            <lucide-folder-search class="size-10 text-gray-300" />
            <p class="mt-4 text-sm font-medium text-gray-700">
              {{ dictionaryEmptyText }}
            </p>
            <el-button link type="primary" class="mt-2" @click="resetSearch">
              清除筛选
            </el-button>
          </div>
        </section>
        <dictionary-items-panel
          v-else-if="selectedDictionary"
          :key="selectedDictionary.id"
          :dictionary="selectedDictionary"
          :can-edit="canEdit"
          :can-delete="canDelete"
          @edit-dictionary="openDictionaryEditor(selectedDictionary)"
          @remove-dictionary="removeDictionary(selectedDictionary)"
        />
      </main>
    </div>

    <dictionary-dialog
      ref="editor"
      :categories="categories"
      @saved="handleDictionarySaved"
    />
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
import DictionaryDialog from './components/DictionaryDialog.vue';
import DictionaryItemsPanel from './components/DictionaryItemsPanel.vue';
import DictionaryNodeDialog from './components/DictionaryNodeDialog.vue';
import { dictionaryQuery, dictionarySearchColumns } from './utils';
import LucideBookOpenText from '~icons/lucide/book-open-text';
import LucideFolderClosed from '~icons/lucide/folder-closed';
import LucideFolderSearch from '~icons/lucide/folder-search';
import LucideLayers3 from '~icons/lucide/layers-3';
import LucidePlus from '~icons/lucide/plus';
import LucidePencil from '~icons/lucide/pencil';
import LucideRefreshCw from '~icons/lucide/refresh-cw';
import LucideSearch from '~icons/lucide/search';
import LucideTrash2 from '~icons/lucide/trash-2';
import type { DictionaryCategoryInfo, DictionaryInfo } from '@/types';
import type { DictionarySearchForm } from './utils';

interface DictionaryTreeNode {
  id: string;
  name: string;
  code?: string;
  type: 'root' | 'category' | 'dictionary';
  children: number;
  depth: number;
  expanded: boolean;
  dictionary?: DictionaryInfo;
}

const store = useStore();
const canEdit = computed(() => store.hasPermission('actions.dictionary.edit'));
const canDelete = computed(() =>
  store.hasPermission('actions.dictionary.delete'),
);
const editor = ref<InstanceType<typeof DictionaryDialog>>();
const nodeDialog = ref<InstanceType<typeof DictionaryNodeDialog>>();
const searchForm = ref<DictionarySearchForm>({});
const dictionaries = ref<DictionaryInfo[]>([]);
const categories = ref<DictionaryCategoryInfo[]>([]);
const categoryFilter = ref('all');
const selectedId = ref<string>();
const dictionaryTotal = ref(0);
const loading = ref(false);
const failed = ref(false);
const busy = ref(false);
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
const visibleDictionaryCount = computed(() => visibleDictionaries.value.length);
const visibleCategoryIds = computed(() => {
  const keyword = treeKeyword.value.trim().toLowerCase();
  if (!keyword) {
    return new Set(categories.value.map((category) => category.id));
  }
  return new Set(
    categories.value
      .filter(
        (category) =>
          category.name.toLowerCase().includes(keyword) ||
          dictionaries.value.some(
            (dictionary) =>
              dictionary.categoryId === category.id &&
              (dictionary.name.toLowerCase().includes(keyword) ||
                dictionary.code.toLowerCase().includes(keyword)),
          ),
      )
      .map((category) => category.id),
  );
});
const treeNodes = computed<DictionaryTreeNode[]>(() => {
  const nodes: DictionaryTreeNode[] = [];
  for (const category of categories.value) {
    if (!visibleCategoryIds.value.has(category.id)) {
      continue;
    }
    const children = visibleDictionaries.value.filter(
      (dictionary) => dictionary.categoryId === category.id,
    );
    nodes.push({
      id: category.id,
      name: category.name,
      type: 'category',
      children: children.length,
      depth: 0,
      expanded: expandedCategoryIds.value.has(category.id),
    });
    if (!expandedCategoryIds.value.has(category.id)) {
      continue;
    }
    for (const dictionary of children) {
      nodes.push({
        id: dictionary.id,
        name: dictionary.name,
        code: dictionary.code,
        type: 'dictionary',
        children: 0,
        depth: 1,
        expanded: false,
        dictionary,
      });
    }
  }
  return nodes;
});
const dictionaryEmptyText = computed(() => {
  if (treeKeyword.value.trim()) {
    return '没有匹配的字典类型';
  }
  return '没有匹配的字典';
});
function expandAll() {
  expandedCategoryIds.value = new Set(
    categories.value.map((category) => category.id),
  );
}

/** 搜索时自动展开匹配字典所属分类，便于看到完整上下文。 */
function handleTreeSearch() {
  const keyword = treeKeyword.value.trim().toLowerCase();
  if (!keyword) {
    return;
  }
  const expanded = new Set(expandedCategoryIds.value);
  for (const dictionary of visibleDictionaries.value) {
    if (dictionary.categoryId) {
      expanded.add(dictionary.categoryId);
    }
  }
  expandedCategoryIds.value = expanded;
}

function collapseAll() {
  expandedCategoryIds.value = new Set();
}

function selectNode(node: DictionaryTreeNode) {
  if (node.type === 'category') {
    const expanded = new Set(expandedCategoryIds.value);
    if (expanded.has(node.id)) {
      expanded.delete(node.id);
    } else {
      expanded.add(node.id);
    }
    expandedCategoryIds.value = expanded;
    selectCategory(node.id);
    return;
  }
  selectedId.value = node.id;
}

function openNodeEditor(node: DictionaryTreeNode) {
  nodeDialog.value?.openEdit(node);
}

async function handleNodeSaved() {
  selectedId.value = undefined;
  categoryFilter.value = 'all';
  await Promise.all([loadCategories(), loadDictionaries(true)]);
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
let filter: DictionarySearchForm = {};

async function loadCategories() {
  categories.value = await api('/sys/dictionary/category-list', {});
}

function selectCategory(categoryId: string) {
  if (categoryFilter.value === categoryId) {
    return;
  }
  categoryFilter.value = categoryId;
  selectedId.value = undefined;
  void loadDictionaries(true);
}

function selectDictionary(dictionaryId: string) {
  selectedId.value = dictionaryId;
}

/** 刷新字典读缓存并重新拉取页面数据，避免跨端读到旧选项。 */
async function refreshPage(): Promise<void> {
  if (refreshing.value) {
    return;
  }
  refreshing.value = true;
  try {
    await api('/sys/cache/clear', { name: 'system.dictionary' });
    categories.value = await api('/sys/dictionary/category-list', {});
    await loadDictionaries(true);
    notify('success', '字典缓存已刷新');
  } finally {
    refreshing.value = false;
  }
}

function openDictionaryEditor(row?: DictionaryInfo, categoryId?: string) {
  editor.value?.open(row, categoryId);
}

async function handleDictionarySaved() {
  selectedId.value = undefined;
  await loadDictionaries(true);
}

async function loadDictionaries(reset = false): Promise<void> {
  if (reset) {
    filter = { ...searchForm.value };
    if (categoryFilter.value !== 'all') {
      filter.categoryId = categoryFilter.value;
    }
    setPageData({ current: 1 });
  }
  const current = ++sequence;
  loading.value = true;
  try {
    const result = await api('/sys/dictionary/list', {
      ...dictionaryQuery(filter),
      limit: pageRange.value,
    });
    if (current !== sequence) {
      return;
    }
    dictionaries.value = result.list;
    dictionaryTotal.value = result.count;
    setPageData({ total: result.count });
    if (!result.list.some((item) => item.id === selectedId.value)) {
      selectedId.value = result.list[0]?.id;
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
  categoryFilter.value = 'all';
  selectedId.value = undefined;
  void loadDictionaries(true);
}

async function removeDictionary(row: DictionaryInfo): Promise<void> {
  await confirm({
    title: `删除字典“${row.name}”？`,
    message: '删除前需要先清空该字典下的全部明细。',
    async confirmCallback() {
      busy.value = true;
      try {
        await api('/sys/dictionary/remove', { id: row.id });
        notify('success', '字典已删除');
        selectedId.value = undefined;
        await loadDictionaries(true);
      } finally {
        busy.value = false;
      }
    },
  });
}

/** 删除分类只解除归属，字典类型和字典项保留。 */
async function removeCategory(id: string, name: string): Promise<void> {
  await confirm({
    title: `删除分类“${name}”？`,
    message: '分类下的字典会保留，并转为无分类状态。',
    opt: { confirmButtonText: '删除分类' },
    async confirmCallback() {
      busy.value = true;
      try {
        await api('/sys/dictionary/category-remove', { id });
        if (categoryFilter.value === id) {
          categoryFilter.value = 'all';
          selectedId.value = undefined;
        }
        notify('success', '分类已删除');
        await Promise.all([loadCategories(), loadDictionaries(true)]);
      } finally {
        busy.value = false;
      }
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

.dictionary-node {
  position: relative;
  display: flex;
  width: 100%;
  min-height: 44px;
  align-items: center;
  gap: 10px;
  border-radius: 10px;
  padding-right: 8px;
  color: var(--color-gray-600);
  font-size: 14px;
  text-align: left;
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

.dictionary-node:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.dictionary-node + .dictionary-node {
  margin-top: 2px;
}

.dictionary-node::after {
  content: '';
  position: absolute;
  left: 18px;
  bottom: -4px;
  width: 1px;
  height: 8px;
  background: var(--color-gray-200);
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
  align-items: center;
  gap: 2px;
}

.dictionary-node:hover .dictionary-node-actions {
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
