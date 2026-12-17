<template>
  <v-dialog
    v-model="visible"
    :title="form.id ? '编辑分类' : '新增分类'"
    width="min(520px, 94vw)"
    :close-on-click-modal="!saving"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    append-to-body
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="88px"
      :disabled="saving"
    >
      <el-form-item label="上级分类">
        <el-select
          v-model="form.parentId"
          class="w-full"
          clearable
          placeholder="顶级分类"
        >
          <el-option
            v-for="option in parentOptions"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="分类名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="100"
          placeholder="请输入分类名称"
        />
      </el-form-item>
      <el-form-item label="分类编码" prop="code">
        <div class="w-full">
          <el-input
            v-model="form.code"
            maxlength="100"
            placeholder="可选，例如：biz_order"
          />
          <div class="mt-1 text-xs leading-5 text-gray-500">
            可留空；填写时以小写字母开头，仅使用小写字母、数字和下划线。
          </div>
        </div>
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
      <el-form-item label="描述备注">
        <el-input
          v-model="form.remark"
          type="textarea"
          :rows="3"
          maxlength="500"
          placeholder="说明该分类的业务用途"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">
        {{ form.id ? '保存修改' : '新增分类' }}
      </el-button>
    </template>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import {
  ElButton,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElOption,
  ElSelect,
} from 'element-plus';
import { VDialog } from '@repo/ui';
import { api, notify } from '@/utils';
import { DICTIONARY_CODE_PATTERN, categorySelectOptions } from '../utils';
import type { FormInstance, FormRules } from 'element-plus';
import type { DictionaryCategoryInfo } from '@/types';

const props = defineProps<{ categories: DictionaryCategoryInfo[] }>();
const emit = defineEmits<{ saved: [] }>();
const visible = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();
const form = ref<{
  id?: string;
  parentId: string | null;
  code: string;
  name: string;
  sort: number;
  remark: string;
}>({
  parentId: null,
  code: '',
  name: '',
  sort: 0,
  remark: '',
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
  code: [
    {
      validator: (_rule, value, callback) => {
        const text = typeof value === 'string' ? value.trim() : '';
        if (text && !DICTIONARY_CODE_PATTERN.test(text)) {
          callback(
            new Error('以小写字母开头，仅使用小写字母、数字和下划线'),
          );
          return;
        }
        callback();
      },
      trigger: 'blur',
    },
  ],
};

/** 上级分类不能选择自身及其下级，避免形成循环层级。 */
const parentOptions = computed(() => {
  const blocked = new Set<string>();
  if (form.value.id) {
    blocked.add(form.value.id);
    const childrenByParent = new Map<string, string[]>();
    for (const category of props.categories) {
      if (!category.parentId) {
        continue;
      }
      const siblings = childrenByParent.get(category.parentId);
      if (siblings) {
        siblings.push(category.id);
      } else {
        childrenByParent.set(category.parentId, [category.id]);
      }
    }
    let pending = [form.value.id];
    while (pending.length) {
      const next: string[] = [];
      for (const parentId of pending) {
        for (const childId of childrenByParent.get(parentId) ?? []) {
          if (blocked.has(childId)) {
            continue;
          }
          blocked.add(childId);
          next.push(childId);
        }
      }
      pending = next;
    }
  }
  return categorySelectOptions(props.categories, blocked);
});

async function showDialog(): Promise<void> {
  visible.value = true;
  await nextTick();
  formRef.value?.clearValidate();
}

/** 打开新增分类表单；传入父分类时预填上级。 */
function openCreate(parentId?: string): void {
  form.value = {
    parentId: parentId ?? null,
    code: '',
    name: '',
    sort: 0,
    remark: '',
  };
  void showDialog();
}

/** 编辑分类时完整回填父级、编码、排序和备注。 */
function openEdit(category: DictionaryCategoryInfo): void {
  form.value = {
    id: category.id,
    parentId: category.parentId,
    code: category.code ?? '',
    name: category.name,
    sort: category.sort,
    remark: category.remark,
  };
  void showDialog();
}

async function save(): Promise<void> {
  if (saving.value || !(await formRef.value?.validate().catch(() => false))) {
    return;
  }
  saving.value = true;
  try {
    await api('/sys/dictionary/category-save', {
      id: form.value.id,
      parentId: form.value.parentId || null,
      code: form.value.code.trim() || null,
      name: form.value.name.trim(),
      sort: form.value.sort,
      remark: form.value.remark.trim(),
    });
    notify('success', '分类已保存');
    visible.value = false;
    emit('saved');
  } finally {
    saving.value = false;
  }
}

defineExpose({ openCreate, openEdit });
</script>
