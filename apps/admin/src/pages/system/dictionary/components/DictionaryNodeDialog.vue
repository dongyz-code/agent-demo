<template>
  <v-dialog
    v-model="visible"
    :title="title"
    width="min(560px, 94vw)"
    :close-on-click-modal="!saving"
    :close-on-press-escape="!saving"
    :show-close="!saving"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="88px"
      :disabled="saving"
    >
      <el-form-item label="节点类型">
        <el-radio-group v-model="form.nodeType" :disabled="!!form.id">
          <el-radio-button value="category">分类目录</el-radio-button>
          <el-radio-button value="dictionary">字典类型</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="所属分类">
        <el-select
          v-model="form.categoryId"
          class="w-full"
          clearable
          :disabled="form.nodeType === 'category'"
          placeholder="无分类"
        >
          <el-option
            v-for="category in categories"
            :key="category.id"
            :label="category.name"
            :value="category.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item
        v-if="form.nodeType === 'category'"
        label="分类名称"
        prop="name"
      >
        <el-input
          v-model="form.name"
          maxlength="100"
          placeholder="请输入分类名称"
        />
      </el-form-item>
      <el-form-item v-else label="类型名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="100"
          placeholder="例如：订单状态"
        />
      </el-form-item>
      <el-form-item
        v-if="form.nodeType === 'dictionary'"
        label="类型编码"
        prop="code"
      >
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
      <el-form-item v-if="form.nodeType === 'category'" label="排序">
        <el-input-number
          v-model="form.sort"
          class="w-full"
          :min="0"
          :max="2147483647"
          :precision="0"
        />
      </el-form-item>
      <el-form-item v-if="form.nodeType === 'dictionary'" label="状态">
        <el-switch
          v-model="form.enabled"
          active-text="启用"
          inactive-text="停用"
        />
      </el-form-item>
      <el-form-item v-if="form.nodeType === 'dictionary'" label="描述备注">
        <el-input
          v-model="form.remark"
          type="textarea"
          :rows="3"
          maxlength="500"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">
        {{ form.id ? '保存修改' : '新增节点' }}
      </el-button>
    </template>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import {
  ElButton,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElOption,
  ElRadioButton,
  ElRadioGroup,
  ElSelect,
  ElSwitch,
} from 'element-plus';
import { VDialog } from '@repo/ui';
import { api, notify } from '@/utils';
import type { FormInstance, FormRules } from 'element-plus';
import type { DictionaryCategoryInfo, DictionaryInfo } from '@/types';

type NodeType = 'category' | 'dictionary';

const props = defineProps<{ categories: DictionaryCategoryInfo[] }>();
const emit = defineEmits<{ saved: [] }>();
const visible = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();
const form = ref<{
  id?: string;
  nodeType: NodeType;
  name: string;
  code?: string;
  categoryId?: string | null;
  sort?: number;
  enabled?: boolean;
  remark?: string;
}>({
  nodeType: 'category',
  name: '',
  categoryId: null,
  sort: 0,
});
const title = computed(() => {
  if (form.value.id) {
    return form.value.nodeType === 'category' ? '编辑分类目录' : '编辑字典类型';
  }
  return '新增字典节点';
});
const rules = computed<FormRules>(() => {
  if (form.value.nodeType === 'category') {
    return {
      name: [
        {
          required: true,
          whitespace: true,
          message: '请输入分类名称',
          trigger: 'blur',
        },
      ],
    };
  }
  return {
    name: [
      {
        required: true,
        whitespace: true,
        message: '请输入类型名称',
        trigger: 'blur',
      },
    ],
    code: [
      { required: true, message: '请输入类型编码', trigger: 'blur' },
      {
        pattern: /^[a-z][a-z0-9_]*$/,
        message: '以小写字母开头，仅使用小写字母、数字和下划线',
        trigger: 'blur',
      },
    ],
  };
});

watch(
  () => form.value.nodeType,
  () => {
    formRef.value?.clearValidate();
  },
);

/** 新增节点时默认挂到当前分类；分类目录本身不挂父级。 */
function openCreate(categoryId?: string): void {
  form.value = {
    nodeType: 'category',
    name: '',
    categoryId: categoryId ?? null,
    sort: 0,
  };
  visible.value = true;
  void nextTick(() => formRef.value?.clearValidate());
}

/** 编辑节点时按真实节点类型回填，编码保持稳定不可修改。 */
function openEdit(node: DictionaryTreeNode): void {
  if (node.type === 'dictionary' && node.dictionary) {
    form.value = {
      id: node.dictionary.id,
      nodeType: 'dictionary',
      name: node.dictionary.name,
      code: node.dictionary.code,
      categoryId: node.dictionary.categoryId,
      enabled: node.dictionary.enabled,
      remark: node.dictionary.remark,
    };
  } else {
    form.value = {
      id: node.id,
      nodeType: 'category',
      name: node.name,
      categoryId: null,
      sort: 0,
    };
  }
  visible.value = true;
  void nextTick(() => formRef.value?.clearValidate());
}

async function save(): Promise<void> {
  if (saving.value || !(await formRef.value?.validate().catch(() => false))) {
    return;
  }
  saving.value = true;
  try {
    if (form.value.nodeType === 'category') {
      await api('/sys/dictionary/category-save', {
        id: form.value.id,
        name: form.value.name.trim(),
        sort: form.value.sort ?? 0,
      });
    } else {
      await api('/sys/dictionary/save', {
        id: form.value.id,
        code: form.value.code ?? '',
        name: form.value.name.trim(),
        categoryId: form.value.categoryId,
        enabled: form.value.enabled ?? true,
        remark: form.value.remark ?? '',
      });
    }
    notify('success', '字典节点已保存');
    visible.value = false;
    emit('saved');
  } finally {
    saving.value = false;
  }
}

interface DictionaryTreeNode {
  id: string;
  name: string;
  type: 'root' | 'category' | 'dictionary';
  dictionary?: DictionaryInfo;
}

defineExpose({ openCreate, openEdit });
</script>
