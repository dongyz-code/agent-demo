<template>
  <section class="flex min-h-full flex-col">
    <div class="grid min-h-[560px] flex-1 gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <dictionary-tree-panel
        v-model:keyword="treeKeyword"
        :categories="categories"
        :dictionaries="visibleDictionaries"
        :visible-category-ids="visibleCategoryIds"
        :selected-id="selectedId"
        :active-category-id="categoryFilter"
        :can-edit="canEdit"
        :can-delete="canDelete"
        :can-refresh="canRefreshCache"
        :refreshing="refreshing"
        @select-category="selectCategory"
        @select-dictionary="selectDictionary"
        @create-category="createCategoryUnder"
        @edit-category="openCategoryEditor"
        @remove-category="removeCategory"
        @refresh="refreshPage"
      >
        <template #pagination>
          <page-component
            v-if="hasMultiplePages"
            class="dictionary-pagination shrink-0 border-t border-gray-100 bg-white px-2"
            @update:model-value="loadDictionaries()"
          />
        </template>
      </dictionary-tree-panel>

      <main
        class="flex min-w-0 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
      >
        <nav
          class="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-3 md:px-5"
          aria-label="字典层级路径"
        >
          <ol class="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
            <template
              v-for="(item, index) in breadcrumbItems"
              :key="`${item.id ?? item.name}-${index}`"
            >
              <li v-if="index > 0" aria-hidden="true" class="text-gray-300">
                <lucide-chevron-right class="size-4" />
              </li>
              <li class="min-w-0">
                <button
                  v-if="item.id && index < breadcrumbItems.length - 1"
                  type="button"
                  class="truncate rounded px-1 py-0.5 text-gray-500 transition hover:bg-gray-50 hover:text-primary"
                  @click="selectCategory(item.id)"
                >
                  {{ item.name }}
                </button>
                <span
                  v-else
                  class="truncate rounded px-1 py-0.5"
                  :class="
                    index === breadcrumbItems.length - 1
                      ? 'bg-gray-100 font-medium text-gray-900'
                      : 'text-gray-500'
                  "
                >
                  {{ item.name }}
                </span>
              </li>
            </template>
          </ol>
          <span
            v-if="selectedDictionary"
            class="dictionary-breadcrumb-badge is-dictionary"
          >
            <span class="size-1.5 rounded-full bg-current" aria-hidden="true" />
            字典类型
          </span>
          <span
            v-else-if="categoryFilter !== 'all'"
            class="dictionary-breadcrumb-badge is-category"
          >
            <span class="size-1.5 rounded-full bg-current" aria-hidden="true" />
            分类目录
          </span>
        </nav>

        <dictionary-overview-panel
          v-if="!selectedDictionary"
          v-model="searchForm"
          :selected-category-name="selectedCategoryName"
          :child-categories="visibleChildCategories"
          :dictionaries="visibleDictionaries"
          :total="dictionaryTotal"
          :loading="loading"
          :failed="failed"
          :can-edit="canEdit"
          :has-active-filter="hasActiveFilter"
          :empty-text="dictionaryEmptyText"
          @search="handleSearchSubmit"
          @reset="resetSearch"
          @select-category="selectCategory"
          @select-dictionary="selectDictionary"
          @create-dictionary="createDictionaryUnder(currentCategoryId())"
        />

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

    <dictionary-category-dialog
      ref="categoryDialog"
      :categories="categories"
      @saved="handleNodeSaved"
    />
    <dictionary-dialog
      ref="dictionaryDialog"
      :categories="categories"
      @saved="handleNodeSaved"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useMediaQuery } from '@vueuse/core';
import { usePage } from '@repo/ui';
import { useStore } from '@/models';
import { api, confirm, notify } from '@/utils';
import DictionaryItemsPanel from './components/DictionaryItemsPanel.vue';
import DictionaryCategoryDialog from './components/DictionaryCategoryDialog.vue';
import DictionaryDialog from './components/DictionaryDialog.vue';
import DictionaryOverviewPanel from './components/DictionaryOverviewPanel.vue';
import DictionaryTreePanel from './components/DictionaryTreePanel.vue';
import { dictionaryQuery, groupCategoriesByParent } from './utils';
import LucideChevronRight from '~icons/lucide/chevron-right';
import type {
  DictionaryCategoryInfo,
  DictionaryInfo,
  DictionaryQuery,
} from '@/types';
import type { DictionarySearchForm } from './utils';

/** 左侧树使用较大的分页大小，只有字典类型超过一页时才显示分页器。 */
const DICTIONARY_PAGE_SIZE = 50;

const store = useStore();
const canEdit = computed(() => store.hasPermission('actions.dictionary.edit'));
const canDelete = computed(() =>
  store.hasPermission('actions.dictionary.delete'),
);
const canRefreshCache = computed(() =>
  store.hasPermission('actions.cache.clear'),
);
const categoryDialog = ref<InstanceType<typeof DictionaryCategoryDialog>>();
const dictionaryDialog = ref<InstanceType<typeof DictionaryDialog>>();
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
const { pageComponent, pageRange, setPageData } = usePage({
  page: {
    size: DICTIONARY_PAGE_SIZE,
    layout: ['slot', 'prev', 'pager', 'next'],
    pagerCount: 5,
  },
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
interface BreadcrumbItem {
  id?: string;
  name: string;
}
/** 面包屑按分类父级链展开；字典作为最后一级展示，分类节点可点击返回。 */
const breadcrumbItems = computed<BreadcrumbItem[]>(() => {
  const dictionary = selectedDictionary.value;
  const categoryId = dictionary
    ? dictionary.categoryId
    : categoryFilter.value === 'all'
      ? null
      : categoryFilter.value;
  if (!categoryId) {
    if (!dictionary) {
      return [{ name: '全部分类' }];
    }
    return [{ name: '未分类' }, { name: dictionary.name }];
  }
  const byId = new Map(
    categories.value.map((category) => [category.id, category]),
  );
  const path: BreadcrumbItem[] = [];
  const visited = new Set<string>();
  let current = byId.get(categoryId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    path.unshift({ id: current.id, name: current.name });
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  if (!path.length) {
    path.push({
      id: categoryId,
      name: dictionary?.categoryName || '分类已删除',
    });
  }
  if (dictionary) {
    path.push({ name: dictionary.name });
  }
  return path;
});
const hasMultiplePages = computed(() => dictionaryTotal.value > DICTIONARY_PAGE_SIZE);
const categoryGroups = computed(() =>
  groupCategoriesByParent(categories.value),
);
const filteringDictionaries = computed(() =>
  Boolean(searchForm.value.search?.trim() || searchForm.value.enabled),
);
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
const visibleChildCategories = computed(() => {
  if (filteringDictionaries.value) {
    return [];
  }
  const parentId = categoryFilter.value === 'all' ? null : categoryFilter.value;
  return (categoryGroups.value.get(parentId) ?? []).filter((category) =>
    visibleCategoryIds.value.has(category.id),
  );
});
const hasActiveFilter = computed(() => {
  return Boolean(
    treeKeyword.value.trim() ||
      categoryFilter.value !== 'all' ||
      filteringDictionaries.value,
  );
});
const dictionaryEmptyText = computed(() => {
  if (treeKeyword.value.trim()) {
    return '没有匹配的分类或字典类型';
  }
  if (selectedCategory.value) {
    return '当前分类下暂无子分类或字典类型，可点击上方按钮新增';
  }
  return '暂无字典分类或字典类型，可点击上方按钮新增';
});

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

/** 右侧概览的新增入口默认挂到当前选中分类下；全部分类时为顶级分类或未分类字典。 */
function currentCategoryId(): string | undefined {
  return categoryFilter.value === 'all' ? undefined : categoryFilter.value;
}

/** 分类入口默认挂到当前选中的分类下，未选择分类时创建顶级分类。 */
function createCategoryUnder(parentId?: string) {
  categoryDialog.value?.openCreate(parentId ?? currentCategoryId());
}

function openCategoryEditor(category: DictionaryCategoryInfo) {
  categoryDialog.value?.openEdit(category);
}

/** 字典入口默认归属当前选中的分类，仍可在字典弹窗内调整所属分类。 */
function createDictionaryUnder(categoryId?: string) {
  dictionaryDialog.value?.openCreate(categoryId);
}

function openDictionaryEditor(row: DictionaryInfo) {
  dictionaryDialog.value?.openEdit(row);
}

async function loadCategories() {
  const list = await api('/sys/dictionary/category-list', {});
  categories.value = list;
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
.dictionary-breadcrumb-badge {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
}

.dictionary-breadcrumb-badge.is-dictionary {
  border: 1px solid color-mix(in srgb, var(--color-primary) 20%, transparent);
  background: var(--color-primary-white);
  color: var(--color-primary);
}

.dictionary-breadcrumb-badge.is-category {
  border: 1px solid color-mix(in srgb, var(--color-warning) 25%, transparent);
  background: color-mix(in srgb, var(--color-warning) 10%, white);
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
</style>
