<template>
  <section class="flex min-h-full flex-col">
    <header class="border-b border-gray-100 px-5 py-5 md:px-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-semibold text-gray-900">
              {{ dictionary.name }}
            </h2>
            <el-tag
              v-if="dictionary.enabled"
              type="success"
              effect="light"
              size="small"
            >
              启用
            </el-tag>
            <el-tag v-else type="info" effect="light" size="small">停用</el-tag>
          </div>
          <div
            class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600"
          >
            <code
              class="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-700"
            >
              {{ dictionary.code }}
            </code>
            <el-button
              link
              aria-label="复制字典编码"
              @click="copyDictionaryCode"
            >
              <lucide-copy class="size-3.5" />
            </el-button>
            <span>{{ dictionary.categoryName || '未分类' }}</span>
            <span>共 {{ total }} 条字典项</span>
          </div>
          <p
            v-if="dictionary.remark"
            class="mt-3 max-w-2xl text-sm text-gray-600"
          >
            {{ dictionary.remark }}
          </p>
        </div>
        <div
          v-if="canEdit || canDelete"
          class="flex shrink-0 items-center gap-1"
        >
          <el-button
            v-if="canEdit"
            link
            type="primary"
            @click="emit('editDictionary')"
          >
            <lucide-pencil class="mr-1 size-3.5" />
            编辑字典
          </el-button>
          <el-button
            v-if="canDelete"
            link
            type="danger"
            @click="emit('removeDictionary')"
          >
            删除
          </el-button>
        </div>
      </div>
    </header>

    <div
      class="flex flex-wrap items-center justify-between gap-3 px-5 py-4 md:px-6"
    >
      <div class="flex items-center gap-2 text-sm font-medium text-gray-800">
        <lucide-list-checks class="text-primary size-4" />
        字典项
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <el-button :loading="exporting" @click="exportItems">
          <lucide-download class="mr-1.5 size-4" />
          导出
        </el-button>
        <el-button v-if="canEdit" @click="importer?.open(dictionary)">
          <lucide-upload class="mr-1.5 size-4" />
          导入 Excel
        </el-button>
        <el-button
          v-if="canEdit"
          type="primary"
          @click="editor?.open(dictionary.id)"
        >
          <lucide-plus class="mr-1.5 size-4" />
          新增字典项
        </el-button>
      </div>
    </div>

    <div class="px-5 pb-1 md:px-6">
      <v-schema-form
        v-model="searchForm"
        mode="search"
        :columns="dictionarySearchColumns"
        :layout="{ labelWidth: '72px' }"
        @submit="handleSearchSubmit"
        @reset="resetSearch"
      />
    </div>
    <el-alert
      v-if="failed"
      title="字典项加载失败，请重新查询。"
      type="error"
      :closable="false"
      class="mx-5 mb-3 md:mx-6"
    />
    <v-table
      class="dictionary-items-table"
      :data="tableData"
      :rows="itemRows"
      :loading="loading"
      :props="{
        emptyText: '暂无字典项，可点击“新增字典项”或“导入 Excel”添加',
      }"
    >
      <template #label="{ row }">
        <el-tag
          :type="tagTypeMeta[row.tagType]?.elType ?? 'info'"
          effect="light"
          size="small"
        >
          {{ row.label }}
        </el-tag>
      </template>
      <template #value="{ row }">
        <span class="inline-flex items-center gap-1">
          <code
            class="rounded bg-gray-100 px-2 py-1 font-mono text-xs text-gray-700"
          >
            {{ row.value }}
          </code>
          <el-button link aria-label="复制字典值" @click="copyValue(row.value)">
            <lucide-copy class="size-3.5" />
          </el-button>
        </span>
      </template>
      <template #isDefault="{ row }">
        <el-tag
          v-if="row.isDefault"
          type="primary"
          effect="light"
          size="small"
        >
          默认
        </el-tag>
        <span v-else class="text-xs text-gray-400">-</span>
      </template>
      <template #enabled="{ row }">
        <el-switch
          v-if="canEdit"
          :model-value="row.enabled"
          :loading="switchingId === row.id"
          :disabled="busy"
          inline-prompt
          active-text="启"
          inactive-text="停"
          @change="toggleEnabled(row)"
        />
        <span
          v-else
          class="dictionary-status"
          :class="{ 'is-disabled': !row.enabled }"
        >
          <span class="size-1.5 rounded-full bg-current" />
          {{ row.enabled ? '启用' : '停用' }}
        </span>
      </template>
      <template #actions="{ row }">
        <el-button
          v-if="canEdit"
          link
          type="primary"
          @click="editor?.open(row.dictionaryId, row)"
        >
          编辑
        </el-button>
        <el-button
          v-if="canDelete"
          link
          type="danger"
          :disabled="busy"
          @click="remove(row)"
        >
          删除
        </el-button>
      </template>
    </v-table>
    <page-component @update:model-value="load()" />

    <dictionary-item-dialog
      ref="editor"
      :dictionary-name="dictionary.name"
      @saved="load()"
    />
    <dictionary-import-dialog ref="importer" @imported="load(true)" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ElAlert, ElButton, ElSwitch, ElTag } from 'element-plus';
import { VSchemaForm, VTable, usePage } from '@repo/ui';
import { copyText } from '@repo/utils-browser';
import { api, apiAxios, confirm, notify } from '@/utils';
import DictionaryItemDialog from './DictionaryItemDialog.vue';
import DictionaryImportDialog from './DictionaryImportDialog.vue';
import {
  dictionaryQuery,
  dictionarySearchColumns,
  downloadBlob,
  itemRows,
  tagTypeMeta,
} from '../utils';
import LucideDownload from '~icons/lucide/download';
import LucideCopy from '~icons/lucide/copy';
import LucideListChecks from '~icons/lucide/list-checks';
import LucidePencil from '~icons/lucide/pencil';
import LucidePlus from '~icons/lucide/plus';
import LucideUpload from '~icons/lucide/upload';
import type { DictionaryInfo, DictionaryItemInfo } from '@/types';
import type { DictionarySearchForm } from '../utils';

const props = defineProps<{
  dictionary: DictionaryInfo;
  canEdit: boolean;
  canDelete: boolean;
}>();
const emit = defineEmits<{
  editDictionary: [];
  removeDictionary: [];
}>();
const editor = ref<InstanceType<typeof DictionaryItemDialog>>();
const importer = ref<InstanceType<typeof DictionaryImportDialog>>();
const searchForm = ref<DictionarySearchForm>({});
const entries = ref<DictionaryItemInfo[]>([]);
const total = ref(0);
const tableData = computed(() => entries.value.map((item) => ({ ...item })));
const loading = ref(false);
const failed = ref(false);
const busy = ref(false);
const switchingId = ref<string>();
const exporting = ref(false);
const { pageComponent, pageRange, setPageData } = usePage({
  page: { size: 20, layout: ['total', 'prev', 'pager', 'next'], pagerCount: 5 },
});
let sequence = 0;
let filter: DictionarySearchForm = {};

async function copyDictionaryCode() {
  await copyText(props.dictionary.code);
  notify('success', '已复制字典编码');
}

async function copyValue(value: string) {
  await copyText(value);
  notify('success', '已复制字典值');
}

async function exportItems() {
  if (exporting.value) {
    return;
  }
  exporting.value = true;
  try {
    const result = await apiAxios.get<Blob>('/sys/dictionary/export', {
      params: { dictionaryId: props.dictionary.id },
      responseType: 'blob',
    });
    downloadBlob(result.data, `${props.dictionary.code}-字典项.xlsx`);
    notify('success', '字典项已导出');
  } catch {
    /** 请求层已统一提示错误。 */
  } finally {
    exporting.value = false;
  }
}

async function load(reset = false): Promise<void> {
  if (reset) {
    filter = { ...searchForm.value };
    setPageData({ current: 1 });
  }
  const current = ++sequence;
  loading.value = true;
  try {
    const result = await api('/sys/dictionary/items', {
      ...dictionaryQuery(filter),
      dictionaryId: props.dictionary.id,
      limit: pageRange.value,
    });
    if (current !== sequence) {
      return;
    }
    entries.value = result.list;
    total.value = result.count;
    setPageData({ total: result.count });
    failed.value = false;
  } catch {
    if (current === sequence) {
      failed.value = true;
    }
  } finally {
    if (current === sequence) {
      loading.value = false;
    }
  }
}

function handleSearchSubmit() {
  void load(true);
}

function resetSearch() {
  searchForm.value = {};
  void load(true);
}

async function remove(row: DictionaryItemInfo): Promise<void> {
  await confirm({
    title: `删除字典项“${row.label}”？`,
    message: '删除后，业务中将不再提供该选项。',
    opt: { confirmButtonText: '删除字典项' },
    async confirmCallback() {
      busy.value = true;
      try {
        await api('/sys/dictionary/item-remove', {
          id: row.id,
          dictionaryId: row.dictionaryId,
        });
        notify('success', '字典项已删除');
        await load(true);
      } finally {
        busy.value = false;
      }
    },
  });
}

/** 快捷启停需提交完整字典项字段，保持回显样式、默认标记与业务缓存失效流程一致。 */
async function toggleEnabled(row: DictionaryItemInfo): Promise<void> {
  if (switchingId.value) {
    return;
  }
  const nextEnabled = !row.enabled;
  switchingId.value = row.id;
  try {
    await api('/sys/dictionary/item-save', {
      id: row.id,
      dictionaryId: row.dictionaryId,
      label: row.label,
      value: row.value,
      tagType: row.tagType,
      isDefault: row.isDefault,
      sort: row.sort,
      enabled: nextEnabled,
      remark: row.remark,
    });
    entries.value = entries.value.map((item) => {
      if (item.id !== row.id) {
        return item;
      }
      return { ...item, enabled: nextEnabled };
    });
    notify('success', `“${row.label}”已${nextEnabled ? '启用' : '停用'}`);
  } catch {
    /** 请求层已统一提示错误，开关保持原状态。 */
  } finally {
    switchingId.value = undefined;
  }
}

onMounted(() => {
  void load();
});
onBeforeUnmount(() => {
  sequence += 1;
});
</script>

<style scoped>
.dictionary-items-table {
  --el-table-header-bg-color: var(--color-gray-50);
  --el-table-header-text-color: var(--color-gray-500);
  --el-table-row-hover-bg-color: var(--color-primary-white);
}

.dictionary-items-table :deep(.el-table__header th.el-table__cell) {
  height: 44px;
  background: var(--color-gray-50);
  font-size: 12px;
  font-weight: 500;
}

.dictionary-items-table :deep(.el-table__body td.el-table__cell) {
  height: 54px;
}

.dictionary-items-table :deep(.el-table__inner-wrapper::before) {
  display: none;
}

.dictionary-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-success);
  font-size: 12px;
}

.dictionary-status.is-disabled {
  color: var(--color-gray-400);
}
</style>
