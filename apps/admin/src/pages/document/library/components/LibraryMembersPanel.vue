<template>
  <section class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-gray-600">{{ accessHint }}</p>
      <div v-if="canManage" class="flex items-center gap-2">
        <el-button
          v-if="selected.length"
          :disabled="saving"
          @click="removeSelected"
        >
          取消所选授权（{{ selected.length }}）
        </el-button>
        <el-button
          type="primary"
          :disabled="loading || saving || failed"
          @click="addVisible = true"
        >
          新增授权
        </el-button>
      </div>
    </div>
    <v-schema-form
      v-model="searchForm"
      mode="search"
      :columns="searchColumns"
      @submit="applySearch"
      @reset="applySearch"
    />
    <el-result v-if="failed" icon="warning" title="授权名单加载失败">
      <template #extra>
        <el-button @click="loadGrants(true)">重新加载</el-button>
      </template>
    </el-result>
    <v-table
      v-else
      :key="tableKey"
      :data="shownGrants"
      :rows="columns"
      :loading="loading || saving"
      :props="{ emptyText: '没有符合条件的授权' }"
      row-key="libraryGrantId"
      @selection-change="selectGrants"
    >
      <template #subjectName="{ row }">{{ grantLabel(row) }}</template>
      <template #subjectType="{ row }">
        {{ row.subjectType === 'group' ? '用户组' : '用户' }}
      </template>
      <template #role="{ row }">
        <el-select
          v-if="canManage"
          :model-value="row.role"
          :disabled="saving || isLastManager(row)"
          :title="isLastManager(row) ? '至少保留一名管理员' : '修改库内身份'"
          class="w-32"
          @change="setRole(row, $event)"
        >
          <el-option label="使用者" value="user" />
          <el-option label="管理员" value="manager" />
        </el-select>
        <span v-else>{{ libraryRoleLabels[row.role] }}</span>
      </template>
      <template #actions="{ row }">
        <el-button
          link
          type="danger"
          :disabled="saving || isLastManager(row)"
          :title="isLastManager(row) ? '至少保留一名管理员' : '取消此项授权'"
          @click="removeGrants([row])"
        >
          取消授权
        </el-button>
      </template>
    </v-table>
    <component :is="pageComponent" @update:model-value="loadGrants()" />
    <grant-add-dialog
      :visible="addVisible"
      :library-id="library.libraryId"
      @close="addVisible = false"
      @saved="acceptGrants"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElButton, ElOption, ElResult, ElSelect } from 'element-plus';
import { VSchemaForm, VTable, usePage } from '@repo/ui';

import { useStore } from '@/models';
import { api, confirm, notify } from '@/utils';
import GrantAddDialog from './GrantAddDialog.vue';
import { grantLabel, libraryRoleLabels } from '../utils';

import type { LibraryGrantInfo, LibraryGrantRole, LibraryInfo } from '@/types';
import type { SchemaFormColumn, TableRow } from '@repo/ui';

/** 名单筛选由服务端执行，降低大规模授权列表的传输量。 */
interface GrantSearchForm extends Record<string, unknown> {
  /** 用户或用户组名称关键词。 */
  search?: string;
  /** 仅展示指定的库内身份。 */
  role?: LibraryGrantRole;
}
const props = defineProps<{
  /** 当前资料库的身份和可见范围。 */
  library: LibraryInfo;
}>();
const emit = defineEmits<{
  /** 保存后刷新资料库当前身份和统计。 */
  changed: [];
}>();
const store = useStore();
const grants = ref<(LibraryGrantInfo & Record<string, unknown>)[]>([]);
const shownGrants = computed(() => grants.value);
const selected = ref<LibraryGrantInfo[]>([]);
const searchForm = ref<GrantSearchForm>({});
const appliedSearch = ref<GrantSearchForm>({});
const loading = ref(false);
const failed = ref(false);
const saving = ref(false);
const addVisible = ref(false);
const tableKey = ref(0);
const { pageComponent, pageRange, setPageData, pageData } = usePage({
  page: { size: 30 },
});
let grantRequestSequence = 0;
let knownGrantCount = 0;
const canManage = computed(
  () =>
    props.library.myRole === 'manager' &&
    store.hasPermission('actions.documents.library-grant'),
);
const managerTotal = ref(0);
const managerCount = computed(() => managerTotal.value);
const accessHint = computed(() => {
  if (props.library.visibility === 'published')
    return '全员可使用；以下为单独授权，取消后仍可能拥有全员使用权限。';
  return '使用者可查阅和检索，管理员可维护文档与授权，具体操作受账号权限限制。';
});
/** 成员搜索沿用后台统一 schema-form 交互。 */
const searchColumns: SchemaFormColumn<GrantSearchForm>[] = [
  {
    dataIndex: 'search',
    title: '成员名称、登录名或邮箱',
    valueType: 'text',
    fieldProps: { clearable: true },
  },
  {
    dataIndex: 'role',
    title: '身份',
    valueType: 'select',
    valueEnum: libraryRoleLabels,
    fieldProps: { clearable: true },
  },
];
const columns = computed<TableRow[]>(() => {
  const result: TableRow[] = [];
  if (canManage.value)
    result.push({
      type: 'selection',
      value: 'selection',
      width: 44,
      selectable: canSelectGrant,
    });
  result.push(
    { label: '成员', value: 'subjectName', slot: 'subjectName', minWidth: 34 },
    { label: '类型', value: 'subjectType', slot: 'subjectType', minWidth: 16 },
    { label: '库内身份', value: 'role', slot: 'role', minWidth: 28 },
  );
  if (canManage.value)
    result.push({
      label: '操作',
      value: 'actions',
      slot: 'actions',
      minWidth: 22,
    });
  return result;
});
/** 应用服务端筛选并重置实际表格选择，避免误操作隐藏成员。 */
function applySearch() {
  appliedSearch.value = { ...searchForm.value };
  selected.value = [];
  tableKey.value += 1;
  setPageData({ current: 1 });
  void loadGrants(true);
}

/**
 * 判断当前对象是否是完整名单里的最后一名管理员。
 * @param grant 当前授权行。
 * @returns 是否必须禁用降级和取消操作。
 */
function isLastManager(grant: LibraryGrantInfo) {
  return grant.role === 'manager' && managerCount.value <= 1;
}

/**
 * 为表格选择列提供最后一名管理员保护。
 * @param row 表格当前行。
 * @returns 是否允许勾选。
 */
function canSelectGrant(row: Record<string, unknown>) {
  return !isLastManager(row as unknown as LibraryGrantInfo);
}

/**
 * 记录当前可见行的选择。
 * @param rows 勾选的授权行。
 */
function selectGrants(rows: LibraryGrantInfo[]) {
  selected.value = rows.filter(
    (row) => row.role !== 'manager' || managerCount.value > 1,
  );
}

/** 新增授权成功后刷新当前页、统计和资料库身份。 */
async function acceptGrants() {
  selected.value = [];
  tableKey.value += 1;
  addVisible.value = false;
  await loadGrants(true);
  emit('changed');
}

/** 加载失败时禁止新增，避免以空名单覆盖尚未读取的授权。 */
async function loadGrants(withCount = false) {
  const sequence = ++grantRequestSequence;
  loading.value = true;
  failed.value = false;
  selected.value = [];
  tableKey.value += 1;
  try {
    const result = await api('/documents/library-grant-list', {
      libraryId: props.library.libraryId,
      search: appliedSearch.value.search,
      subjectType: undefined,
      role: appliedSearch.value.role,
      limit: pageRange.value,
      withCount,
    });
    if (sequence !== grantRequestSequence) return;
    grants.value = result.list.map((grant) => ({ ...grant }));
    managerTotal.value = result.managerCount;
    if (withCount) {
      knownGrantCount = result.count;
      setPageData({ total: result.count });
      const lastPage = Math.max(
        1,
        Math.ceil(result.count / pageData.value.size),
      );
      if (pageData.value.current > lastPage) {
        setPageData({ current: lastPage });
        await loadGrants();
        return;
      }
    }
  } catch {
    if (sequence !== grantRequestSequence) return;
    failed.value = true;
  } finally {
    if (sequence === grantRequestSequence) loading.value = false;
  }
}

/** 通过授权对象更新角色，服务端按唯一主体更新，不传完整授权名单。 */
async function persistRole(grant: LibraryGrantInfo, role: LibraryGrantRole) {
  if (!canManage.value || saving.value) return;
  saving.value = true;
  try {
    await api('/documents/library-grant-update', {
      libraryId: props.library.libraryId,
      update: {
        subjectType: grant.subjectType,
        subjectId: grant.subjectId,
        role,
      },
    });
    await loadGrants();
    emit('changed');
    notify('success', '授权身份已更新');
  } catch {
    // 保存失败时保留原身份。
  } finally {
    saving.value = false;
  }
}

/**
 * 确认后变更一条授权身份，取消或失败均不修改原有身份。
 * @param grant 准备变更的授权。
 * @param role 目标库内身份。
 */
async function setRole(grant: LibraryGrantInfo, role: LibraryGrantRole) {
  if (isLastManager(grant) || role === grant.role) return;
  await confirm({
    title: `将“${grantLabel(grant)}”设为${libraryRoleLabels[role]}？`,
    message: '此修改立即生效。如果修改自己的身份，你也可能失去管理权限。',
    opt: { confirmButtonText: '变更身份' },
    async confirmCallback() {
      await persistRole(grant, role);
    },
  });
}

/** 将当前表格选择交给与单条操作共用的取消流程。 */
function removeSelected() {
  void removeGrants(selected.value);
}

/**
 * 校验最终名单后确认取消授权，禁止批量取消全部管理员。
 * @param targets 需要取消的完整授权行。
 */
async function removeGrants(targets: LibraryGrantInfo[]) {
  const managerRemovals = targets.filter(
    (grant) => grant.role === 'manager',
  ).length;
  if (managerCount.value - managerRemovals < 1) {
    notify('warning', '至少保留一名管理员，请取消勾选一名管理员后重试');
    return;
  }
  await confirm({
    title: `取消 ${targets.length} 项授权？`,
    message:
      '其他用户组、单独授权和全员使用权限仍可能让这些成员继续访问。取消自己的授权可能使你失去访问权限。',
    opt: { confirmButtonText: '取消授权' },
    async confirmCallback() {
      if (!canManage.value || saving.value) return;
      saving.value = true;
      try {
        await api('/documents/library-grant-update', {
          libraryId: props.library.libraryId,
          removeGrantIds: targets.map((grant) => grant.libraryGrantId),
        });
        selected.value = [];
        tableKey.value += 1;
        const removedIds = new Set(
          targets.map((grant) => grant.libraryGrantId),
        );
        const actualRemovedCount = grants.value.filter((grant) =>
          removedIds.has(grant.libraryGrantId),
        ).length;
        knownGrantCount = Math.max(0, knownGrantCount - actualRemovedCount);
        setPageData({ total: knownGrantCount });
        const lastPage = Math.max(
          1,
          Math.ceil(knownGrantCount / pageData.value.size),
        );
        if (pageData.value.current > lastPage) {
          setPageData({ current: lastPage });
        }
        await loadGrants(true);
        emit('changed');
        notify('success', `已取消 ${targets.length} 项授权`);
      } catch {
        // 失败时保留服务端确认的当前名单。
      } finally {
        saving.value = false;
      }
    },
  });
}

onMounted(() => {
  void loadGrants(true);
});
</script>
