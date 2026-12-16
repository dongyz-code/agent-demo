<template>
  <v-dialog
    v-model="visible"
    title="导入字典项"
    width="min(600px, 94vw)"
    :close-on-click-modal="!importing"
    :close-on-press-escape="!importing"
    :show-close="!importing"
    append-to-body
    @closed="reset"
  >
    <div v-if="dictionary" class="flex flex-col gap-5">
      <div class="flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-3">
        <div
          class="text-primary flex size-10 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm"
        >
          <lucide-book-open-text class="size-5" />
        </div>
        <div class="min-w-0">
          <p class="truncate text-sm font-medium text-gray-800">
            {{ dictionary.name }}
          </p>
          <p class="mt-0.5 truncate font-mono text-xs text-gray-600">
            {{ dictionary.code }}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-medium text-gray-800">使用 Excel 工作簿</h3>
          <p class="mt-1 text-xs leading-5 text-gray-600">
            请使用导出文件或标准模板，填写“新增”“更新”或“删除”操作。
          </p>
        </div>
        <el-button
          link
          type="primary"
          :disabled="exporting || importing"
          @click="downloadTemplate"
        >
          <lucide-file-down class="mr-1 size-4" />
          下载模板
        </el-button>
      </div>

      <input
        ref="fileInput"
        class="hidden"
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        @change="handleFileInput"
      />
      <div
        v-if="!file"
        class="dictionary-dropzone"
        :class="{ 'is-dragging': isDragging, 'is-disabled': importing }"
        role="button"
        tabindex="0"
        aria-label="选择或拖入 Excel 文件"
        @click="chooseFile"
        @keydown.enter="chooseFile"
        @keydown.space.prevent="chooseFile"
        @dragenter.prevent.stop="handleDragEnter"
        @dragover.prevent.stop
        @dragleave.prevent.stop="handleDragLeave"
        @drop.prevent.stop="handleDrop"
      >
        <div
          class="bg-primary-white text-primary flex size-12 items-center justify-center rounded-full"
        >
          <lucide-cloud-upload class="size-6" />
        </div>
        <p class="mt-3 text-sm font-medium text-gray-700">
          拖拽 Excel 文件到这里
        </p>
        <p class="mt-1 text-xs text-gray-600">
          或点击选择文件，支持 .xlsx，最大 25 MB
        </p>
      </div>
      <div
        v-else
        class="flex items-center gap-3 rounded-lg border border-gray-200 px-4 py-3"
      >
        <div
          class="bg-success-white text-success flex size-10 shrink-0 items-center justify-center rounded-lg"
        >
          <lucide-file-spreadsheet class="size-5" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium text-gray-800">
            {{ file.name }}
          </p>
          <p class="mt-0.5 text-xs text-gray-600">
            {{ formatFileSize(file.size) }}
          </p>
        </div>
        <el-button
          :disabled="importing"
          link
          aria-label="移除已选文件"
          @click="file = undefined"
        >
          <lucide-x class="size-4" />
        </el-button>
      </div>

      <el-alert type="info" :closable="false" show-icon>
        <template #title>
          <span class="text-xs leading-5">
            任意一行无效都会取消整次导入。更新或删除需保留字典项 ID；新增行的 ID
            必须留空。
          </span>
        </template>
      </el-alert>
      <p v-if="validationError" class="text-danger text-sm" role="alert">
        {{ validationError }}
      </p>
      <p
        v-if="result"
        class="bg-success-white text-success rounded-lg px-4 py-3 text-sm"
        role="status"
      >
        导入完成：新增 {{ result.created }} 项，更新
        {{ result.updated }} 项，删除 {{ result.deleted }} 项。
      </p>
    </div>

    <template #footer>
      <el-button :disabled="importing" @click="visible = false">
        {{ result ? '关闭' : '取消' }}
      </el-button>
      <el-button
        v-if="!result"
        type="primary"
        :loading="importing"
        :disabled="!file || !!validationError"
        @click="importFile"
      >
        <lucide-upload v-if="!importing" class="mr-1.5 size-4" />
        开始导入
      </el-button>
    </template>
  </v-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { ElAlert, ElButton } from 'element-plus';
import { VDialog } from '@repo/ui';
import { apiAxios, notify } from '@/utils';
import { downloadBlob } from '../utils';
import LucideBookOpenText from '~icons/lucide/book-open-text';
import LucideCloudUpload from '~icons/lucide/cloud-upload';
import LucideFileDown from '~icons/lucide/file-down';
import LucideFileSpreadsheet from '~icons/lucide/file-spreadsheet';
import LucideUpload from '~icons/lucide/upload';
import LucideX from '~icons/lucide/x';
import type { DictionaryInfo } from '@/types';

interface DictionaryImportResult {
  created: number;
  updated: number;
  deleted: number;
  rows: number;
}

const emit = defineEmits<{ imported: [] }>();
const visible = ref(false);
const dictionary = ref<DictionaryInfo>();
const file = ref<File>();
const result = ref<DictionaryImportResult>();
const fileInput = ref<HTMLInputElement>();
const isDragging = ref(false);
const importing = ref(false);
const exporting = ref(false);
const validationError = ref('');
let dragDepth = 0;

function open(row: DictionaryInfo) {
  dictionary.value = row;
  visible.value = true;
}

function reset() {
  file.value = undefined;
  result.value = undefined;
  validationError.value = '';
  isDragging.value = false;
  dragDepth = 0;
}

function chooseFile() {
  if (!importing.value) {
    fileInput.value?.click();
  }
}

function handleFileInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const selected = input.files?.[0];
  input.value = '';
  if (selected) {
    selectFile(selected);
  }
}

function handleDragEnter() {
  if (importing.value) {
    return;
  }
  dragDepth += 1;
  isDragging.value = true;
}

function handleDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    isDragging.value = false;
  }
}

function handleDrop(event: DragEvent) {
  dragDepth = 0;
  isDragging.value = false;
  const selected = event.dataTransfer?.files[0];
  if (!importing.value && selected) {
    selectFile(selected);
  }
}

function selectFile(selected: File) {
  validationError.value = '';
  if (!selected.name.toLowerCase().endsWith('.xlsx')) {
    file.value = undefined;
    validationError.value = '文件格式不支持，请选择 .xlsx 格式的 Excel 文件。';
    return;
  }
  if (selected.size > 25 * 1024 * 1024) {
    file.value = undefined;
    validationError.value = '文件超过 25 MB，请拆分后再导入。';
    return;
  }
  if (!selected.size) {
    file.value = undefined;
    validationError.value = '文件内容为空，请选择有效的工作簿。';
    return;
  }
  file.value = selected;
}

function formatFileSize(size: number) {
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`;
  }
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

async function downloadTemplate() {
  if (!dictionary.value || exporting.value) {
    return;
  }
  exporting.value = true;
  try {
    const response = await apiAxios.get<Blob>('/sys/dictionary/export', {
      params: { dictionaryId: dictionary.value.id },
      responseType: 'blob',
    });
    downloadBlob(
      response.data,
      `${dictionary.value.code}-导入模板.xlsx`,
    );
  } catch {
    /** 请求层已统一提示错误。 */
  } finally {
    exporting.value = false;
  }
}

async function importFile() {
  if (
    !dictionary.value ||
    !file.value ||
    importing.value ||
    validationError.value
  ) {
    return;
  }
  const body = new FormData();
  body.append('file', file.value);
  importing.value = true;
  try {
    const response = await apiAxios.post<DictionaryImportResult>(
      `/sys/dictionary/import?dictionaryId=${encodeURIComponent(dictionary.value.id)}`,
      body,
    );
    result.value = response.data;
    notify('success', '字典项导入完成');
    emit('imported');
  } catch {
    /** 请求层已统一提示错误，保留已选文件便于修正后重试。 */
  } finally {
    importing.value = false;
  }
}

defineExpose({ open });
</script>

<style scoped>
.dictionary-dropzone {
  display: flex;
  min-height: 176px;
  cursor: pointer;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1px dashed var(--color-gray-300);
  border-radius: 12px;
  padding: 24px;
  background: var(--color-gray-50);
  text-align: center;
  transition:
    border-color 180ms ease-out,
    background-color 180ms ease-out;
}

.dictionary-dropzone:hover,
.dictionary-dropzone.is-dragging {
  border-color: var(--color-primary);
  background: var(--color-primary-white);
}

.dictionary-dropzone:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.dictionary-dropzone.is-disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
</style>
