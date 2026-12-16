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
      <el-form-item
        v-if="form.nodeType === 'category'"
        label="上级分类"
      >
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
      <el-form-item v-else label="所属分类">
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
      <el-form-item
        :label="form.nodeType === 'category' ? '分类名称' : '类型名称'"
        prop="name"
      >
        <el-input
          v-model="form.name"
          maxlength="100"
          :placeholder="
            form.nodeType === 'category'
              ? '请输入分类名称'
              : '例如：订单状态'
          "
        />
      </el-form-item>
      <el-form-item
        v-if="form.nodeType === 'category'"
        label="分类编码"
        prop="code"
      >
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
      <el-form-item v-else label="类型编码" prop="code">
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
      <el-form-item v-else label="状态">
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
          placeholder="说明该分类或字典类型的业务用途"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">
        {{ saveText }}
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
import {
  DICTIONARY_CODE_PATTERN,
  categorySelectOptions,
} from '../utils';
import type { FormInstance, FormRules } from 'element-plus';
import type {
  DictionaryCategoryInfo,
  DictionaryInfo,
} from '@/types';
import type { DictionaryTreeNode } from '../utils';

type NodeType = 'category' | 'dictionary';

const props = defineProps<{ categories: DictionaryCategoryInfo[] }>();
const emit = defineEmits<{ saved: [] }>();
const visible = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();
const form = ref<{
  id?: string;
  nodeType: NodeType;
  parentId: string | null;
  categoryId: string | null;
  name: string;
  code: string;
  sort: number;
  enabled: boolean;
  remark: string;
}>({
  nodeType: 'dictionary',
  parentId: null,
  categoryId: null,
  name: '',
  code: '',
  sort: 0,
  enabled: true,
  remark: '',
});

const title = computed(() => {
  const isCategory = form.value.nodeType === 'category';
  if (form.value.id) {
    return isCategory ? '编辑分类目录' : '编辑字典类型';
  }
  return isCategory ? '新增分类' : '新增字典';
});

const saveText = computed(() => {
  if (form.value.id) {
    return '保存修改';
  }
  return form.value.nodeType === 'category' ? '新增分类' : '新增字典';
});

const categoryOptions = computed(() => categorySelectOptions(props.categories));

/** 上级分类排除自身及全部下级，避免界面提交必然被服务端拒绝的层级。 */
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
    const queue = [form.value.id];
    while (queue.length) {
      const current = queue.shift();
      if (!current) {
        break;
      }
      for (const childId of childrenByParent.get(current) ?? []) {
        if (blocked.has(childId)) {
          continue;
        }
        blocked.add(childId);
        queue.push(childId);
      }
    }
  }
  return categoryOptions.value.filter((option) => !blocked.has(option.value));
});

const rules = computed<FormRules>(() => {
  const nameRule = {
    required: true,
    whitespace: true,
    message:
      form.value.nodeType === 'category' ? '请输入分类名称' : '请输入类型名称',
    trigger: 'blur' as const,
  };
  if (form.value.nodeType === 'category') {
    return {
      name: [nameRule],
      code: [
        {
          validator: (_rule, value, callback) => {
            const text = typeof value === 'string' ? value.trim() : '';
            if (text && !DICTIONARY_CODE_PATTERN.test(text)) {
              callback(
                new Error(
                  '以小写字母开头，仅使用小写字母、数字和下划线',
                ),
              );
              return;
            }
            callback();
          },
          trigger: 'blur' as const,
        },
      ],
    };
  }
  return {
    name: [nameRule],
    code: [
      {
        required: true,
        whitespace: true,
        message: '请输入类型编码',
        trigger: 'blur' as const,
      },
      {
        pattern: DICTIONARY_CODE_PATTERN,
        message: '以小写字母开头，仅使用小写字母、数字和下划线',
        trigger: 'blur' as const,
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

async function showDialog(): Promise<void> {
  visible.value = true;
  await nextTick();
  formRef.value?.clearValidate();
}

/** 新增分类：传入父分类时预填上级分类，未传则创建顶级分类。 */
function openCreateCategory(parentId?: string): void {
  form.value = {
    nodeType: 'category',
    parentId: parentId ?? null,
    categoryId: null,
    name: '',
    code: '',
    sort: 0,
    enabled: true,
    remark: '',
  };
  void showDialog();
}

/** 新增字典：传入分类时预填所属分类，未传则创建未分类字典。 */
function openCreateDictionary(categoryId?: string): void {
  form.value = {
    nodeType: 'dictionary',
    parentId: null,
    categoryId: categoryId ?? null,
    name: '',
    code: '',
    sort: 0,
    enabled: true,
    remark: '',
  };
  void showDialog();
}

/** 编辑分类时完整回填父级、编码、排序和备注，避免保存时清空已有字段。 */
function openCategory(category: DictionaryCategoryInfo): void {
  form.value = {
    id: category.id,
    nodeType: 'category',
    parentId: category.parentId,
    categoryId: null,
    name: category.name,
    code: category.code ?? '',
    sort: category.sort,
    enabled: true,
    remark: category.remark,
  };
  void showDialog();
}

/** 编辑字典类型时完整回填所属分类、状态和备注。 */
function openDictionary(dictionary: DictionaryInfo): void {
  form.value = {
    id: dictionary.id,
    nodeType: 'dictionary',
    parentId: null,
    categoryId: dictionary.categoryId,
    name: dictionary.name,
    code: dictionary.code,
    sort: 0,
    enabled: dictionary.enabled,
    remark: dictionary.remark,
  };
  void showDialog();
}

/** 树节点快捷编辑入口。 */
function openEdit(node: DictionaryTreeNode): void {
  if (node.type === 'category' && node.category) {
    openCategory(node.category);
    return;
  }
  if (node.dictionary) {
    openDictionary(node.dictionary);
  }
}

async function save(): Promise<void> {
  if (saving.value || !(await formRef.value?.validate().catch(() => false))) {
    return;
  }
  saving.value = true;
  try {
    const name = form.value.name.trim();
    const remark = form.value.remark.trim();
    if (form.value.nodeType === 'category') {
      await api('/sys/dictionary/category-save', {
        id: form.value.id,
        parentId: form.value.parentId || null,
        code: form.value.code.trim() || null,
        name,
        remark,
        sort: form.value.sort,
      });
    } else {
      await api('/sys/dictionary/save', {
        id: form.value.id,
        code: form.value.code.trim(),
        name,
        categoryId: form.value.categoryId || null,
        enabled: form.value.enabled,
        remark,
      });
    }
    notify('success', '字典节点已保存');
    visible.value = false;
    emit('saved');
  } finally {
    saving.value = false;
  }
}

defineExpose({
  openCreateCategory,
  openCreateDictionary,
  openEdit,
  openCategory,
  openDictionary,
});
</script>
