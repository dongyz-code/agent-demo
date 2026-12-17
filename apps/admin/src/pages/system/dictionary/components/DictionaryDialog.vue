<template>
  <v-dialog
    v-model="visible"
    :title="form.id ? '编辑字典' : '新增字典'"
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
      <el-form-item label="所属分类">
        <el-select
          v-model="form.categoryId"
          class="w-full"
          clearable
          placeholder="未分类"
        >
          <el-option
            v-for="option in categoryOptions"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="字典名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="100"
          placeholder="例如：订单状态"
        />
      </el-form-item>
      <el-form-item label="字典编码" prop="code">
        <div class="w-full">
          <el-input
            v-model="form.code"
            :disabled="!!form.id"
            maxlength="100"
            placeholder="例如：order_status"
          />
          <div class="mt-1 text-xs leading-5 text-gray-500">
            小写字母开头，仅含小写字母、数字和下划线；创建后不可修改。
          </div>
        </div>
      </el-form-item>
      <el-form-item label="状态">
        <el-switch
          v-model="form.enabled"
          active-text="启用"
          inactive-text="停用"
        />
      </el-form-item>
      <el-form-item label="描述备注">
        <el-input
          v-model="form.remark"
          type="textarea"
          :rows="3"
          maxlength="500"
          placeholder="说明该字典类型的业务用途"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">
        {{ form.id ? '保存修改' : '新增字典' }}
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
  ElOption,
  ElSelect,
  ElSwitch,
} from 'element-plus';
import { VDialog } from '@repo/ui';
import { api, notify } from '@/utils';
import { categorySelectOptions, DICTIONARY_CODE_PATTERN } from '../utils';
import type { FormInstance, FormRules } from 'element-plus';
import type { DictionaryCategoryInfo, DictionaryInfo } from '@/types';

const props = defineProps<{ categories: DictionaryCategoryInfo[] }>();
const emit = defineEmits<{ saved: [] }>();
const visible = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();
const form = ref<{
  id?: string;
  categoryId: string | null;
  code: string;
  name: string;
  enabled: boolean;
  remark: string;
}>({
  categoryId: null,
  code: '',
  name: '',
  enabled: true,
  remark: '',
});

const categoryOptions = computed(() => categorySelectOptions(props.categories));

const rules: FormRules = {
  name: [
    {
      required: true,
      whitespace: true,
      message: '请输入字典名称',
      trigger: 'blur',
    },
  ],
  code: [
    {
      required: true,
      whitespace: true,
      message: '请输入字典编码',
      trigger: 'blur',
    },
    {
      pattern: DICTIONARY_CODE_PATTERN,
      message: '以小写字母开头，仅使用小写字母、数字和下划线',
      trigger: 'blur',
    },
  ],
};

async function showDialog(): Promise<void> {
  visible.value = true;
  await nextTick();
  formRef.value?.clearValidate();
}

/** 新增字典类型；传入分类时预填所属分类，仍可在表单中调整。 */
function openCreate(categoryId?: string): void {
  form.value = {
    categoryId: categoryId ?? null,
    code: '',
    name: '',
    enabled: true,
    remark: '',
  };
  void showDialog();
}

/** 编辑字典类型时完整回填所属分类、状态和备注。 */
function openEdit(dictionary: DictionaryInfo): void {
  form.value = {
    id: dictionary.id,
    categoryId: dictionary.categoryId,
    code: dictionary.code,
    name: dictionary.name,
    enabled: dictionary.enabled,
    remark: dictionary.remark,
  };
  void showDialog();
}

async function save(): Promise<void> {
  if (saving.value || !(await formRef.value?.validate().catch(() => false))) {
    return;
  }
  saving.value = true;
  try {
    await api('/sys/dictionary/save', {
      id: form.value.id,
      code: form.value.code.trim(),
      name: form.value.name.trim(),
      categoryId: form.value.categoryId || null,
      enabled: form.value.enabled,
      remark: form.value.remark.trim(),
    });
    notify('success', '字典已保存');
    visible.value = false;
    emit('saved');
  } finally {
    saving.value = false;
  }
}

defineExpose({ openCreate, openEdit });
</script>
