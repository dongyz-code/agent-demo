<template>
  <aside class="flex min-w-0 flex-col bg-gray-50/70 lg:border-r">
    <div class="border-b border-gray-200 bg-white px-4 py-3">
      <div class="flex items-center justify-between gap-2">
        <strong>字典分类</strong>
        <el-button
          v-if="canRefresh"
          link
          type="primary"
          size="small"
          :loading="refreshing"
          @click="emit('refresh')"
        >
          <lucide-refresh-cw v-if="!refreshing" class="mr-1 size-3.5" />
          刷新缓存
        </el-button>
      </div>
    </div>

    <div class="border-b border-gray-100 px-3 py-3">
      <el-input
        :model-value="keyword"
        class="w-full"
        clearable
        placeholder="搜索分类、类型名称或编码"
        :prefix-icon="LucideSearch"
        @update:model-value="handleKeywordUpdate"
      />
    </div>

    <div
      class="flex items-center justify-between border-b border-gray-100 bg-white px-4 py-2"
    >
      <div class="flex items-center gap-1">
        <el-button link size="small" @click="expandAll">全部展开</el-button>
        <el-button link size="small" @click="collapseAll">全部折叠</el-button>
      </div>
      <span class="text-xs text-gray-500">
        分类 {{ categories.length }} · 字典 {{ total }}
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
                node.type === 'category' ? LucideFolderClosed : LucideBookOpenText
              "
              class="size-4 shrink-0"
              :class="node.type === 'category' ? 'text-warning' : 'text-primary'"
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
              aria-label="在此分类下新增分类"
              @click="emit('createCategory', node.id)"
            >
              <lucide-folder-plus class="size-3.5" />
            </el-button>
            <el-button
              v-if="canEdit && node.type === 'category'"
              link
              aria-label="在此分类下新增字典"
              @click="emit('createDictionary', node.id)"
            >
              <lucide-plus class="size-3.5" />
            </el-button>
            <el-button
              v-if="canEdit"
              link
              aria-label="编辑节点"
              @click="emit('editNode', node)"
            >
              <lucide-pencil class="size-3.5" />
            </el-button>
            <el-button
              v-if="canDelete && node.type === 'dictionary' && node.dictionary"
              link
              type="danger"
              aria-label="删除字典"
              @click="removeDictionaryNode(node)"
            >
              <lucide-trash-2 class="size-3.5" />
            </el-button>
            <el-button
              v-if="canDelete && node.type === 'category'"
              link
              type="danger"
              aria-label="删除分类"
              @click="emit('removeCategory', node.id, node.name)"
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
      <el-empty :description="treeEmptyText" :image-size="72" />
    </div>

    <div
      class="hidden items-center justify-between border-t border-gray-100 bg-white px-4 py-2 text-xs text-gray-500 lg:flex"
    >
      <span>点击分类切换，悬停操作</span>
      <span>黄色为分类，蓝色为类型</span>
    </div>

    <slot name="pagination" />
  </aside>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ElButton, ElEmpty, ElInput } from 'element-plus';
import { groupCategoriesByParent } from '../utils';
import LucideBookOpenText from '~icons/lucide/book-open-text';
import LucideChevronRight from '~icons/lucide/chevron-right';
import LucideFolderClosed from '~icons/lucide/folder-closed';
import LucideFolderPlus from '~icons/lucide/folder-plus';
import LucidePencil from '~icons/lucide/pencil';
import LucidePlus from '~icons/lucide/plus';
import LucideRefreshCw from '~icons/lucide/refresh-cw';
import LucideSearch from '~icons/lucide/search';
import LucideTrash2 from '~icons/lucide/trash-2';
import type { DictionaryCategoryInfo, DictionaryInfo } from '@/types';
import type { DictionaryTreeNode } from '../utils';

const props = defineProps<{
  categories: DictionaryCategoryInfo[];
  /** 当前页字典数据，与分类组合成层级树；未分类字典挂在根层级。 */
  dictionaries: DictionaryInfo[];
  /** 页面根据分类/字典关键词筛选后的可见分类集合。 */
  visibleCategoryIds: Set<string>;
  selectedId?: string;
  activeCategoryId: string;
  canEdit: boolean;
  canDelete: boolean;
  canRefresh: boolean;
  refreshing: boolean;
  keyword: string;
  /** 服务端按当前搜索与分类条件返回的字典总数。 */
  total: number;
}>();

const emit = defineEmits<{
  'update:keyword': [value: string];
  selectCategory: [categoryId: string];
  selectDictionary: [dictionaryId: string];
  createCategory: [parentId: string];
  createDictionary: [categoryId: string];
  editNode: [node: DictionaryTreeNode];
  removeCategory: [id: string, name: string];
  removeDictionary: [dictionary: DictionaryInfo];
  refresh: [];
}>();

const expandedCategoryIds = ref(new Set<string>());

/** 分类数据刷新后默认展开全部节点，便于查看多级分类。 */
watch(
  () => props.categories.map((category) => category.id).join(','),
  () => {
    expandedCategoryIds.value = new Set(
      props.categories.map((category) => category.id),
    );
  },
  { immediate: true },
);

const categoryGroups = computed(() =>
  groupCategoriesByParent(props.categories),
);

const treeNodes = computed<DictionaryTreeNode[]>(() => {
  const nodes: DictionaryTreeNode[] = [];
  const visibleCategories = props.visibleCategoryIds;
  const visibleDicts = props.dictionaries;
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
  for (const category of props.categories) {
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

const treeEmptyText = computed(() => {
  if (props.keyword.trim()) {
    return '没有匹配的分类或字典节点';
  }
  return '暂无字典分类或字典类型';
});

function isActiveNode(node: DictionaryTreeNode): boolean {
  if (node.type === 'category') {
    return props.activeCategoryId === node.id;
  }
  return props.selectedId === node.id;
}

function expandAll() {
  expandedCategoryIds.value = new Set(
    props.categories.map((category) => category.id),
  );
}

function collapseAll() {
  expandedCategoryIds.value = new Set();
}

/** 搜索时展开全部分类，确保匹配节点所在层级直接可见。 */
function handleKeywordUpdate(value: string) {
  emit('update:keyword', value);
  if (value.trim()) {
    expandAll();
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
    emit('selectCategory', node.id);
    return;
  }
  emit('selectDictionary', node.id);
}

function removeDictionaryNode(node: DictionaryTreeNode) {
  if (node.dictionary) {
    emit('removeDictionary', node.dictionary);
  }
}
</script>

<style scoped>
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
</style>
