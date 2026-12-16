<template>
  <section
    v-loading="loading"
    class="flex min-h-[420px] flex-col gap-4"
  >
    <div class="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <v-schema-form
        v-model="searchForm"
        mode="search"
        :columns="dictionarySearchColumns"
        :layout="{ labelWidth: '72px' }"
        @submit="emit('search')"
        @reset="emit('reset')"
      />
    </div>

    <el-alert
      v-if="failed"
      title="字典加载失败，请重新查询。"
      type="error"
      :closable="false"
    />

    <div
      class="flex flex-col justify-between gap-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"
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
            <strong class="text-gray-900">{{ childCategories.length }}</strong>
          </span>
          <span>
            字典类型：
            <strong class="text-gray-900">{{ dictionaries.length }}</strong>
          </span>
          <span>
            查询总数：
            <strong class="text-gray-900">{{ total }}</strong>
          </span>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <el-button v-if="canEdit" @click="emit('createCategory')">
          <lucide-folder-plus class="mr-1.5 size-4" />
          新增分类
        </el-button>
        <el-button
          v-if="canEdit"
          type="primary"
          @click="emit('createDictionary')"
        >
          <lucide-plus class="mr-1.5 size-4" />
          新增字典
        </el-button>
      </div>
    </div>

    <div
      v-if="childCategories.length || dictionaries.length"
      class="grid gap-4 md:grid-cols-2 2xl:grid-cols-3"
    >
      <button
        v-for="category in childCategories"
        :key="category.id"
        type="button"
        class="dictionary-card group"
        @click="emit('selectCategory', category.id)"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex min-w-0 items-center gap-3">
            <span class="dictionary-card-icon dictionary-card-icon--category">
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
        <p class="mt-3 line-clamp-2 min-h-10 text-left text-sm text-gray-600">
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
        v-for="dictionary in dictionaries"
        :key="dictionary.id"
        type="button"
        class="dictionary-card group"
        @click="emit('selectDictionary', dictionary.id)"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex min-w-0 items-center gap-3">
            <span class="dictionary-card-icon">
              <lucide-book-open-text class="size-5" />
            </span>
            <span class="min-w-0 text-left">
              <span class="flex items-center gap-2">
                <span class="truncate text-sm font-semibold text-gray-900">
                  {{ dictionary.name }}
                </span>
                <span v-if="!dictionary.enabled" class="text-xs text-gray-400">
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
        <p class="mt-3 line-clamp-2 min-h-10 text-left text-sm text-gray-600">
          {{ dictionary.remark || '暂无描述备注' }}
        </p>
        <span
          class="mt-3 flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-500"
        >
          <span>
            包含
            <strong class="font-medium text-gray-700">
              {{ dictionary.itemCount }}
            </strong>
            个字典项
          </span>
          <span class="inline-flex items-center gap-0.5 text-primary">
            进入查看
            <lucide-chevron-right
              class="size-4 transition-transform group-hover:translate-x-0.5"
            />
          </span>
        </span>
      </button>
    </div>

    <div
      v-else-if="!loading && !failed"
      class="flex flex-col items-center rounded-lg border border-dashed border-gray-300 bg-white px-6 py-12 text-center shadow-sm"
    >
      <lucide-folder-search class="size-10 text-gray-300" />
      <p class="mt-4 text-sm font-medium text-gray-700">{{ emptyText }}</p>
      <el-button
        v-if="hasActiveFilter"
        link
        type="primary"
        class="mt-2"
        @click="emit('reset')"
      >
        清除筛选
      </el-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ElAlert, ElButton } from 'element-plus';
import { VSchemaForm } from '@repo/ui';
import { dictionarySearchColumns } from '../utils';
import LucideBookOpenText from '~icons/lucide/book-open-text';
import LucideChevronRight from '~icons/lucide/chevron-right';
import LucideFolderClosed from '~icons/lucide/folder-closed';
import LucideFolderPlus from '~icons/lucide/folder-plus';
import LucideFolderSearch from '~icons/lucide/folder-search';
import LucidePlus from '~icons/lucide/plus';
import type { DictionaryCategoryInfo, DictionaryInfo } from '@/types';
import type { DictionarySearchForm } from '../utils';

const props = defineProps<{
  modelValue: DictionarySearchForm;
  selectedCategoryName: string;
  childCategories: DictionaryCategoryInfo[];
  dictionaries: DictionaryInfo[];
  total: number;
  loading: boolean;
  failed: boolean;
  canEdit: boolean;
  hasActiveFilter: boolean;
  emptyText: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: DictionarySearchForm];
  search: [];
  reset: [];
  selectCategory: [categoryId: string];
  selectDictionary: [dictionaryId: string];
  createCategory: [];
  createDictionary: [];
}>();

const searchForm = computed({
  get: () => props.modelValue,
  set: (value: DictionarySearchForm) => emit('update:modelValue', value),
});
</script>

<style scoped>
.dictionary-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid var(--color-gray-200);
  border-radius: 8px;
  padding: 16px;
  background: white;
  box-shadow: 0 1px 2px rgb(15 23 42 / 4%);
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
</style>
