<template>
  <v-dialog
    :model-value="visible"
    title="新增授权"
    width="min(1120px, calc(100vw - 32px))"
    append-to-body
    :close-on-click-modal="!saving"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @close="emit('close')"
  >
    <el-form :disabled="saving" @submit.prevent="searchChanged">
      <div
        class="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4"
      >
        <div>
          <div class="text-sm font-semibold text-gray-900">授权对象</div>
          <div class="mt-1 text-xs text-gray-500">
            搜索后勾选，可跨页累计选择；也可直接授权全部匹配对象。
          </div>
        </div>
        <el-radio-group v-model="subjectType" @change="changeType">
          <el-radio-button value="user">用户</el-radio-button>
          <el-radio-button value="group">用户组</el-radio-button>
        </el-radio-group>
      </div>
      <div class="flex flex-wrap items-center gap-3 py-4">
        <el-input
          v-model="keyword"
          class="w-full max-w-lg"
          clearable
          :placeholder="
            subjectType === 'group'
              ? '搜索用户组名称'
              : '搜索昵称、登录名或邮箱'
          "
          @input="searchChanged"
        />
        <span class="text-sm text-gray-600">
          {{ pageData.total }} 个可授权对象
        </span>
        <el-button
          :disabled="loading || searchPending || saving || pageData.total === 0"
          @click="addAllMatching"
        >
          授权全部 {{ pageData.total }} 个匹配对象
        </el-button>
      </div>
    </el-form>
    <div class="grid min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section class="min-w-0 lg:pr-5">
        <div
          class="mb-2 flex items-center justify-between text-sm text-gray-600"
        >
          <span>搜索结果</span>
          <span>已选 {{ selected.length }} 个</span>
        </div>
        <v-table
          :data="subjects"
          :rows="columns"
          :loading="loading || searchPending"
          :props="{ emptyText: emptyLabel }"
          row-key="id"
          max-height="calc(100vh - 430px)"
        >
          <template #selected-header>
            <el-checkbox
              :model-value="currentPageSelected"
              :indeterminate="currentPagePartiallySelected"
              aria-label="选择当前页对象"
              :disabled="!subjects.length || saving || searchPending"
              @change="toggleCurrentPage"
            />
          </template>
          <template #selected="{ row }">
            <el-checkbox
              :model-value="isSelected(row.id)"
              :aria-label="`选择${subjectLabel(row)}`"
              :disabled="saving || searchPending"
              @change="toggle(row)"
            />
          </template>
          <template #name="{ row }">{{ subjectLabel(row) }}</template>
        </v-table>
        <component :is="pageComponent" @update:model-value="loadPage" />
      </section>
      <aside
        class="mt-4 flex min-h-56 flex-col border-t border-gray-200 pt-4 lg:mt-0 lg:min-h-0 lg:border-l lg:pt-0 lg:pl-5"
      >
        <div class="mb-3 flex items-center justify-between">
          <div>
            <h3 class="text-sm font-semibold text-gray-900">已选对象</h3>
            <p class="mt-1 text-xs text-gray-500">
              {{ selected.length }} 个，可跨页累计
            </p>
          </div>
          <el-button
            v-if="selected.length"
            link
            :disabled="saving"
            @click="selected = []"
          >
            清空
          </el-button>
        </div>
        <el-input
          v-if="selected.length > 8"
          v-model="selectedSearch"
          class="mb-2"
          size="small"
          clearable
          placeholder="在已选对象中查找"
        />
        <div
          v-if="filteredSelected.length"
          class="min-h-0 flex-1 space-y-1 overflow-auto lg:max-h-[calc(100vh-510px)]"
        >
          <div
            v-for="subject in visibleFilteredSelected"
            :key="subject.id"
            class="flex items-center gap-2 border-b border-gray-100 py-2"
          >
            <div class="min-w-0 flex-1">
              <div class="truncate text-sm text-gray-900">
                {{ subject.name }}
              </div>
              <div
                v-if="subject.username || subject.email"
                class="truncate text-xs text-gray-500"
              >
                {{ subject.username || subject.email }}
              </div>
            </div>
            <el-button
              link
              :disabled="saving"
              :aria-label="`从已选对象移除${subject.name}`"
              @click="toggle(subject)"
            >
              移除
            </el-button>
          </div>
          <p
            v-if="filteredSelected.length > visibleFilteredSelected.length"
            class="py-2 text-xs text-gray-500"
          >
            共找到 {{ filteredSelected.length }} 项，仅展示前
            {{ visibleFilteredSelected.length }} 项。
          </p>
        </div>
        <p v-else class="flex-1 py-6 text-sm text-gray-500">
          {{
            selected.length
              ? '没有符合条件的已选对象。'
              : '勾选搜索结果后，对象会显示在这里。'
          }}
        </p>
        <div class="mt-4 border-t border-gray-200 pt-4">
          <div class="mb-2 text-sm font-medium text-gray-900">分配身份</div>
          <el-radio-group
            v-model="role"
            class="flex flex-col items-start gap-2"
          >
            <el-radio value="user">使用者</el-radio>
            <el-radio value="manager">管理员</el-radio>
          </el-radio-group>
          <p class="mt-2 text-xs leading-5 text-gray-600">
            {{
              role === 'manager'
                ? '可维护文档与授权，具体操作受账号权限限制。'
                : '可查看、下载和检索文档，不可修改文档或授权。'
            }}
          </p>
        </div>
      </aside>
    </div>
    <template #footer>
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button
        type="primary"
        :disabled="!selected.length || saving"
        :loading="saving"
        @click="confirm"
      >
        为 {{ selected.length }} 个对象授权
      </el-button>
    </template>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  ElButton,
  ElCheckbox,
  ElInput,
  ElRadio,
  ElRadioButton,
  ElRadioGroup,
} from 'element-plus';
import { VDialog, VTable, usePage } from '@repo/ui';

import { api, confirm as confirmAction, notify } from '@/utils';

import type { LibraryGrantRole, LibraryGrantSubjectType } from '@/types';
import type { TableRow } from '@repo/ui';
import type { GrantSubject } from '../types';

const props = defineProps<{
  /** 弹窗是否显示；每次打开都会重置搜索和选择。 */
  visible: boolean;
  /** 搜索候选项时服务端复核管理权限的资料库标识。 */
  libraryId: string;
}>();
const emit = defineEmits<{
  /** 用户取消或关闭弹窗，不写入授权。 */
  close: [];
  /** 自己完成保存后通知父页刷新授权当前页。 */
  saved: [];
}>();
const subjectType = ref<LibraryGrantSubjectType>('user');
const keyword = ref('');
const selectedSearch = ref('');
const role = ref<LibraryGrantRole>('user');
const subjects = ref<(GrantSubject & Record<string, unknown>)[]>([]);
const selected = ref<GrantSubject[]>([]);
const loading = ref(false);
const saving = ref(false);
const failed = ref(false);
const searchPending = ref(false);
const { pageComponent, pageRange, setPageData, pageData } = usePage({
  page: { size: 20 },
});
/** 搜索可并发返回，只接受最后一次请求且仍处于当前打开周期的结果。 */
let searchSequence = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
/** 搜索结果使用独立复选框，跨页选择由本地稳定 ID 保留。 */
const columns = computed<TableRow[]>(() => {
  const result: TableRow[] = [
    { label: '选择', value: 'selected', slot: 'selected', width: 48 },
    { label: '名称', value: 'name', slot: 'name', minWidth: 200 },
  ];
  if (subjectType.value === 'user') {
    result.push(
      { label: '登录名', value: 'username', minWidth: 160 },
      { label: '邮箱', value: 'email', minWidth: 200 },
    );
  }
  return result;
});
const selectedIds = computed(
  () => new Set(selected.value.map((item) => item.id)),
);
const filteredSelected = computed(() => {
  const search = selectedSearch.value.trim().toLocaleLowerCase();
  if (!search) return selected.value;
  return selected.value.filter((subject) =>
    [subject.name, subject.username, subject.email]
      .filter(Boolean)
      .some((value) => value!.toLocaleLowerCase().includes(search)),
  );
});
const visibleFilteredSelected = computed(() =>
  filteredSelected.value.slice(0, 100),
);
const currentPageSelected = computed(
  () =>
    subjects.value.length > 0 &&
    subjects.value.every((subject) => selectedIds.value.has(subject.id)),
);
const currentPagePartiallySelected = computed(
  () =>
    subjects.value.some((subject) => selectedIds.value.has(subject.id)) &&
    !currentPageSelected.value,
);
const emptyLabel = computed(() => {
  if (failed.value) return '搜索失败，请修改关键词重试';
  if (loading.value) return '正在查找可授权对象';
  if (keyword.value.trim()) return '没有匹配结果，请更换关键词';
  if (subjectType.value === 'group') return '暂无可添加的用户组';
  return '暂无可添加的用户';
});

watch(
  () => props.visible,
  (opened) => {
    searchSequence += 1;
    if (searchTimer) clearTimeout(searchTimer);
    if (!opened) return;
    subjectType.value = 'user';
    keyword.value = '';
    selectedSearch.value = '';
    role.value = 'user';
    selected.value = [];
    subjects.value = [];
    failed.value = false;
    searchPending.value = false;
    setPageData({ current: 1, total: 0 });
    void search(true);
  },
);

/** 切换对象类型时重置搜索和选择，避免把用户标识当成用户组提交。 */
async function changeType() {
  if (searchTimer) clearTimeout(searchTimer);
  selected.value = [];
  selectedSearch.value = '';
  keyword.value = '';
  subjects.value = [];
  setPageData({ current: 1, total: 0 });
  await search(true);
}

/** 搜索词变更后从第一页重新查询。 */
function searchChanged() {
  if (searchTimer) clearTimeout(searchTimer);
  searchSequence += 1;
  searchPending.value = true;
  failed.value = false;
  subjects.value = [];
  setPageData({ current: 1, total: 0 });
  searchTimer = setTimeout(() => {
    void search(true);
  }, 250);
}

/** 搜索可授权对象，丢弃过期响应并保留其他关键词下的勾选。 */
async function search(reset = true) {
  if (reset) {
    setPageData({ current: 1, total: 0 });
    searchPending.value = true;
  }
  const sequence = ++searchSequence;
  loading.value = true;
  failed.value = false;
  try {
    const result = await api('/documents/library-subject-search', {
      libraryId: props.libraryId,
      subjectType: subjectType.value,
      search: keyword.value,
      limit: pageRange.value,
      withCount: reset,
    });
    if (sequence !== searchSequence) return;
    subjects.value = result.list.map((item) => ({ ...item }));
    if (reset) setPageData({ total: result.count });
    searchPending.value = false;
  } catch {
    if (sequence !== searchSequence) return;
    subjects.value = [];
    setPageData({ total: 0 });
    searchPending.value = false;
    failed.value = true;
  } finally {
    if (sequence === searchSequence) loading.value = false;
  }
}

/** 加载翻页结果而不重置当前筛选和总数。 */
function loadPage() {
  void search(false);
}

/**
 * 切换一个候选项的勾选，搜索结果替换时继续保留其展示名。
 * @param subject 当前类型下的候选对象。
 */
function toggle(subject: GrantSubject) {
  if (saving.value) return;
  if (selectedIds.value.has(subject.id)) {
    selected.value = selected.value.filter((item) => item.id !== subject.id);
    return;
  }
  if (selected.value.length >= 5_000) {
    notify('warning', '最多手动选择 5000 个对象，请使用搜索缩小范围');
    return;
  }
  selected.value = [...selected.value, subject];
}

/** 判断当前候选是否已跨页选中。 */
function isSelected(id: string) {
  return selectedIds.value.has(id);
}

/** 选择或取消当前页，不影响其他页已选对象。 */
function toggleCurrentPage(value: boolean | string | number) {
  const selectedById = new Map(
    selected.value.map((subject) => [subject.id, subject]),
  );
  if (value) {
    for (const subject of subjects.value) {
      if (selectedById.size >= 5_000) break;
      selectedById.set(subject.id, subject);
    }
  } else {
    for (const subject of subjects.value) selectedById.delete(subject.id);
  }
  selected.value = [...selectedById.values()];
}

/** 展示账号识别信息，降低重名用户的授权误选风险。 */
function subjectLabel(subject: GrantSubject) {
  if (subject.username) return `${subject.name}（${subject.username}）`;
  return subject.name;
}

/** 确认后由服务端按当前筛选批量授权所有未授权对象。 */
async function addAllMatching() {
  if (!pageData.value.total || searchPending.value || saving.value) return;
  const total = pageData.value.total;
  const search = keyword.value;
  const selectedType = subjectType.value;
  const selectedRole = role.value;
  await confirmAction({
    title: `为 ${total} 个匹配对象授权？`,
    message: '系统将按当前搜索条件授权所有尚未授权的对象。',
    opt: { confirmButtonText: '确认授权' },
    async confirmCallback() {
      await saveGrant({ search }, total, selectedType, selectedRole);
    },
  });
}

/** 给跨页选中的对象批量授权。 */
async function confirm() {
  if (!selected.value.length || saving.value) return;
  await saveGrant(
    { subjectIds: selected.value.map((subject) => subject.id) },
    selected.value.length,
    subjectType.value,
    role.value,
  );
}

/** 新增授权使用专用增量接口，避免提交整份授权名单。 */
async function saveGrant(
  selection: { subjectIds?: string[]; search?: string },
  count: number,
  selectedType: LibraryGrantSubjectType,
  selectedRole: LibraryGrantRole,
) {
  saving.value = true;
  try {
    await api('/documents/library-grant-add', {
      libraryId: props.libraryId,
      subjectType: selectedType,
      ...selection,
      role: selectedRole,
    });
    emit('saved');
    notify('success', `已为 ${count} 个对象添加授权`);
  } catch {
    // 请求层已提示错误；保留选择和原名单，便于重试。
  } finally {
    saving.value = false;
  }
}
</script>
