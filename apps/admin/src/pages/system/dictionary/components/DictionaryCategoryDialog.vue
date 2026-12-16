<template>
  <v-dialog
    v-model="visible"
    :title="form.id ? '编辑字典分类' : '新增字典分类'"
    width="min(520px, 94vw)"
    :close-on-click-modal="!saving"
    :close-on-press-escape="!saving"
  >
    <div class="flex flex-col gap-4">
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-width="72px"
        :disabled="saving"
      >
        <el-form-item label="分类名称" prop="name">
          <el-input
            v-model="form.name"
            maxlength="100"
            placeholder="请输入分类名称"
          />
        </el-form-item>
        <el-form-item label="排序" prop="sort">
          <el-input-number
            v-model="form.sort"
            class="w-full"
            :min="0"
            :max="2147483647"
            :precision="0"
          />
        </el-form-item>
        <el-form-item label="说明">
          <div class="w-full text-xs leading-5 text-gray-500">
            分类用于归类字典类型，不承载业务取值。
          </div>
        </el-form-item>
      </el-form>
      <v-table
        :data="categories"
        :rows="rows"
        :props="{ emptyText: '暂无分类' }"
        max-height="320"
      >
        <template #name="{ row }">
          <span class="font-medium text-gray-800">{{ row.name }}</span>
        </template>
        <template #dictionaryCount="{ row }">
          {{ categoryCounts[row.id] ?? 0 }} 个
        </template>
        <template #actions="{ row }">
          <el-button link type="primary" @click="edit(row)">编辑</el-button>
          <el-button
            v-if="store.hasPermission('actions.dictionary.delete')"
            link
            type="danger"
            @click="remove(row)"
          >
            删除
          </el-button>
        </template>
      </v-table>
      <p class="text-xs leading-5 text-gray-500">
        删除分类不会删除字典类型和字典项；其中的字典会转为无分类状态。
      </p>
    </div>
    <template #footer>
      <el-button :disabled="saving" @click="resetForm">
        {{ form.id ? '取消编辑' : '清空' }}
      </el-button>
      <el-button type="primary" :loading="saving" @click="save">
        {{ form.id ? '保存修改' : '新增分类' }}
      </el-button>
    </template>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ElButton,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
} from 'element-plus';
import { VDialog, VTable } from '@repo/ui';

import { api, confirm, notify } from '@/utils';
import { useStore } from '@/models';

import type { DictionaryCategoryInfo } from '@/types';
import type { FormInstance, FormRules } from 'element-plus';
import type { TableRow } from '@repo/ui';

const props = defineProps<{ dictionaryCounts?: Record<string, number> }>();
const emit = defineEmits<{ changed: [] }>();
const store = useStore();
const visible = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();
const categories = ref<DictionaryCategoryInfo[]>([]);
const form = ref<{ id?: string; name: string; sort: number }>({
  name: '',
  sort: 0,
});
const rules: FormRules = {
  name: [
    {
      required: true,
      whitespace: true,
      message: '请输入分类名称',
      trigger: 'blur',
    },
  ],
  sort: [
    {
      required: true,
      type: 'number',
      message: '请输入排序值',
      trigger: 'blur',
    },
  ],
};
const rows: TableRow[] = [
  { label: '分类名称', value: 'name', slot: 'name', minWidth: 160 },
  {
    label: '字典数量',
    value: 'dictionaryCount',
    slot: 'dictionaryCount',
    width: 100,
  },
  { label: '排序', value: 'sort', width: 90 },
  { label: '操作', value: 'actions', slot: 'actions', width: 110 },
];
const categoryCounts = computed(() => props.dictionaryCounts ?? {});

function open() {
  visible.value = true;
  resetForm();
  void load();
}

function resetForm() {
  form.value = { name: '', sort: 0 };
  formRef.value?.clearValidate();
}

async function load() {
  categories.value = await api('/sys/dictionary/category-list', {});
}

function edit(category: DictionaryCategoryInfo) {
  form.value = { ...category };
}

async function save() {
  if (saving.value || !(await formRef.value?.validate().catch(() => false))) {
    return;
  }
  const name = form.value.name.trim();
  saving.value = true;
  try {
    await api('/sys/dictionary/category-save', { ...form.value, name });
    resetForm();
    await load();
    emit('changed');
    notify('success', '分类已保存');
  } finally {
    saving.value = false;
  }
}

async function remove(category: DictionaryCategoryInfo) {
  await confirm({
    title: `删除分类“${category.name}”？`,
    message: '该分类中的字典会保留，并转为无分类状态。',
    opt: { confirmButtonText: '删除分类' },
    async confirmCallback() {
      await api('/sys/dictionary/category-remove', { id: category.id });
      await load();
      emit('changed');
      notify('success', '分类已删除');
    },
  });
}

defineExpose({ open });
</script>
