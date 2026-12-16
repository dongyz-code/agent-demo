<template>
  <el-drawer
    v-model="visible"
    title="用户组成员管理"
    size="min(1120px, 96vw)"
    append-to-body
    :show-close="!saving"
    :close-on-click-modal="!saving"
    :close-on-press-escape="!saving"
  >
    <el-tabs v-model="activeTab" class="member-tabs" @tab-change="changeTab">
      <el-tab-pane label="组内成员" name="members">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <el-input
            v-model="memberSearch"
            class="w-full max-w-md"
            clearable
            placeholder="搜索昵称、登录名或邮箱"
            @input="searchMembers"
          />
          <span class="text-sm text-gray-600">
            共 {{ memberPageData.total }} 人
          </span>
          <el-button
            v-if="selectedMembers.length"
            type="danger"
            plain
            :loading="saving"
            @click="removeSelectedMembers"
          >
            移除所选（{{ selectedMembers.length }}）
          </el-button>
          <el-button
            v-if="selectedMembers.length"
            link
            :disabled="saving"
            @click="selectedMembers = []"
          >
            清空选择
          </el-button>
        </div>
        <div
          v-if="selectedMembers.length"
          class="mb-3 flex flex-wrap items-center gap-2 border-y border-gray-200 py-2"
          aria-live="polite"
        >
          <span class="mr-1 text-sm text-gray-600">
            待移除 {{ selectedMembers.length }} 人
          </span>
          <el-input
            v-if="selectedMembers.length > 8"
            v-model="selectedMemberSearch"
            class="w-48"
            size="small"
            clearable
            placeholder="查找已选成员"
          />
          <el-tag
            v-for="member in visibleFilteredSelectedMembers"
            :key="member.userId"
            :closable="!saving"
            @close="toggleMember(member)"
          >
            {{ member.nickname }} · {{ member.username }}
          </el-tag>
          <span
            v-if="
              filteredSelectedMembers.length >
              visibleFilteredSelectedMembers.length
            "
            class="text-xs text-gray-500"
          >
            共找到 {{ filteredSelectedMembers.length }} 人，仅展示前
            {{ visibleFilteredSelectedMembers.length }} 人
          </span>
          <span
            v-if="!filteredSelectedMembers.length"
            class="text-xs text-gray-500"
          >
            没有符合条件的已选成员
          </span>
        </div>
        <el-result v-if="memberFailed" icon="warning" title="组内成员加载失败">
          <template #extra>
            <el-button @click="loadMembers(true)">重新加载</el-button>
          </template>
        </el-result>
        <v-table
          v-else
          :data="members"
          :rows="memberRows"
          :loading="memberLoading || memberSearchPending"
          :props="{ emptyText: '没有符合条件的组成员' }"
          row-key="userId"
          max-height="calc(100vh - 330px)"
        >
          <template #selected-header>
            <el-checkbox
              :model-value="currentMemberPageSelected"
              :indeterminate="currentMemberPagePartiallySelected"
              :disabled="!members.length || saving"
              aria-label="选择当前页成员"
              @change="toggleCurrentMemberPage"
            />
          </template>
          <template #selected="{ row }">
            <el-checkbox
              :model-value="isMemberSelected(row.userId)"
              :disabled="saving"
              :aria-label="`选择${row.nickname}（${row.username}）`"
              @change="toggleMember(row)"
            />
          </template>
        </v-table>
        <component
          v-if="!memberFailed"
          :is="memberPageComponent"
          @update:model-value="loadMembers()"
        />
      </el-tab-pane>
      <el-tab-pane :label="candidateTabLabel" name="candidates">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <el-input
            v-model="candidateSearch"
            class="w-full max-w-md"
            clearable
            placeholder="搜索昵称、登录名或邮箱"
            @input="searchCandidates"
          />
          <el-button
            :disabled="
              candidateLoading ||
              candidateSearchPending ||
              candidateFailed ||
              saving ||
              candidatePageData.total === 0
            "
            @click="addAllMatching"
          >
            加入全部 {{ candidatePageData.total }} 个匹配用户
          </el-button>
        </div>
        <div
          class="grid min-h-0 grid-cols-1 gap-0 lg:grid-cols-[minmax(0,1fr)_300px]"
        >
          <div class="min-w-0 lg:pr-5">
            <div
              class="mb-2 flex items-center justify-between text-sm text-gray-600"
            >
              <span>
                匹配 {{ candidatePageData.total }} 个尚未加入的启用用户
              </span>
              <span>已选择 {{ selectedCandidateIds.length }} 人</span>
            </div>
            <el-result
              v-if="candidateFailed"
              icon="warning"
              title="候选用户加载失败"
            >
              <template #extra>
                <el-button @click="loadCandidates(true)">重新加载</el-button>
              </template>
            </el-result>
            <v-table
              v-else
              :data="candidates"
              :rows="candidateRows"
              :loading="candidateLoading || candidateSearchPending"
              :props="{ emptyText: candidateEmptyText }"
              row-key="userId"
              max-height="calc(100vh - 370px)"
            >
              <template #selected-header>
                <el-checkbox
                  :model-value="currentPageSelected"
                  :indeterminate="currentPagePartiallySelected"
                  aria-label="选择当前页用户"
                  :disabled="
                    !candidates.length || candidateSearchPending || saving
                  "
                  @change="toggleCurrentPage"
                />
              </template>
              <template #selected="{ row }">
                <el-checkbox
                  :model-value="isCandidateSelected(row.userId)"
                  :disabled="saving || candidateSearchPending"
                  :aria-label="`选择${row.nickname}（${row.username}）`"
                  @change="toggleCandidate(row)"
                />
              </template>
            </v-table>
            <component
              v-if="!candidateFailed"
              :is="candidatePageComponent"
              @update:model-value="loadCandidates()"
            />
          </div>
          <aside
            class="mt-4 flex min-h-52 flex-col border-t border-gray-200 pt-4 lg:mt-0 lg:min-h-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5"
          >
            <div class="mb-3 flex items-center justify-between">
              <div>
                <h3 class="text-sm font-semibold text-gray-900">待加入名单</h3>
                <p class="mt-1 text-xs text-gray-500">
                  已选 {{ selectedCandidateIds.length }} 人，可跨页选择
                </p>
              </div>
              <el-button
                v-if="selectedCandidates.length"
                link
                :disabled="saving"
                @click="selectedCandidates = []"
              >
                清空
              </el-button>
            </div>
            <el-input
              v-if="selectedCandidates.length > 8"
              v-model="selectedCandidateSearch"
              class="mb-2"
              size="small"
              clearable
              placeholder="在已选用户中查找"
            />
            <div
              v-if="filteredSelectedCandidates.length"
              class="min-h-0 flex-1 space-y-1 overflow-auto lg:max-h-[calc(100vh-430px)]"
            >
              <div
                v-for="user in visibleFilteredSelectedCandidates"
                :key="user.userId"
                class="flex items-center gap-2 border-b border-gray-100 py-2"
              >
                <div class="min-w-0 flex-1">
                  <div class="truncate text-sm text-gray-900">
                    {{ user.nickname }}
                  </div>
                  <div class="truncate text-xs text-gray-500">
                    {{ user.username }} · {{ user.email || '无邮箱' }}
                  </div>
                </div>
                <el-button
                  link
                  :disabled="saving"
                  :aria-label="`从待加入名单移除${user.nickname}`"
                  @click="toggleCandidate(user)"
                >
                  移除
                </el-button>
              </div>
              <p
                v-if="
                  filteredSelectedCandidates.length >
                  visibleFilteredSelectedCandidates.length
                "
                class="py-2 text-xs text-gray-500"
              >
                共找到 {{ filteredSelectedCandidates.length }} 人，仅展示前
                {{ visibleFilteredSelectedCandidates.length }} 项。
              </p>
            </div>
            <p v-else class="flex-1 py-6 text-sm text-gray-500">
              {{
                selectedCandidates.length
                  ? '没有符合条件的已选用户。'
                  : '勾选左侧用户后，名单会显示在这里。'
              }}
            </p>
            <el-button
              class="mt-3 w-full"
              type="primary"
              :disabled="!selectedCandidateIds.length || saving"
              :loading="saving"
              @click="addSelectedCandidates"
            >
              加入所选 {{ selectedCandidateIds.length }} 人
            </el-button>
          </aside>
        </div>
      </el-tab-pane>
    </el-tabs>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import {
  ElButton,
  ElCheckbox,
  ElDrawer,
  ElInput,
  ElResult,
  ElTabPane,
  ElTabs,
} from 'element-plus';
import { VTable, usePage } from '@repo/ui';

import { api, confirm, notify } from '@/utils';

import type { UserGroupMemberInfo } from '@/types';
import type { TableRow } from '@repo/ui';

const emit = defineEmits<{ saved: [] }>();
const visible = ref(false);
const userGroupId = ref('');
const activeTab = ref('members');
const memberSearch = ref('');
const candidateSearch = ref('');
const selectedMemberSearch = ref('');
const selectedCandidateSearch = ref('');
const members = shallowRef<(UserGroupMemberInfo & Record<string, unknown>)[]>(
  [],
);
const candidates = shallowRef<
  (UserGroupMemberInfo & Record<string, unknown>)[]
>([]);
const selectedMembers = shallowRef<
  (UserGroupMemberInfo & Record<string, unknown>)[]
>([]);
const selectedCandidates = shallowRef<
  (UserGroupMemberInfo & Record<string, unknown>)[]
>([]);
const memberLoading = ref(false);
const candidateLoading = ref(false);
const memberFailed = ref(false);
const candidateFailed = ref(false);
const memberSearchPending = ref(false);
const candidateSearchPending = ref(false);
const membersLoaded = ref(false);
const candidatesLoaded = ref(false);
const saving = ref(false);
const maxManualSelection = 5_000;
const {
  pageComponent: memberPageComponent,
  pageRange: memberPageRange,
  setPageData: setMemberPageData,
  pageData: memberPageData,
} = usePage({ page: { size: 20 } });
const {
  pageComponent: candidatePageComponent,
  pageRange: candidatePageRange,
  setPageData: setCandidatePageData,
  pageData: candidatePageData,
} = usePage({ page: { size: 20 } });
let memberRequestSequence = 0;
let candidateRequestSequence = 0;
let memberSearchTimer: ReturnType<typeof setTimeout> | undefined;
let candidateSearchTimer: ReturnType<typeof setTimeout> | undefined;

onBeforeUnmount(() => {
  if (memberSearchTimer) clearTimeout(memberSearchTimer);
  if (candidateSearchTimer) clearTimeout(candidateSearchTimer);
});

const memberRows: TableRow[] = [
  { label: '选择', slot: 'selected', value: 'selected', width: 48 },
  { label: '昵称', value: 'nickname', minWidth: 160 },
  { label: '登录名', value: 'username', minWidth: 160 },
  { label: '邮箱', value: 'email', minWidth: 200 },
];
const candidateRows: TableRow[] = [
  {
    label: '选择',
    slot: 'selected',
    value: 'selection',
    width: 48,
  },
  { label: '昵称', value: 'nickname', minWidth: 160 },
  { label: '登录名', value: 'username', minWidth: 160 },
  { label: '邮箱', value: 'email', minWidth: 200 },
];
const selectedCandidateIds = computed(() =>
  selectedCandidates.value.map((user) => user.userId),
);
const selectedMemberIds = computed(() =>
  selectedMembers.value.map((user) => user.userId),
);
const filteredSelectedMembers = computed(() => {
  const keyword = selectedMemberSearch.value.trim().toLocaleLowerCase();
  if (!keyword) return selectedMembers.value;
  return selectedMembers.value.filter((user) =>
    [user.nickname, user.username, user.email]
      .filter(Boolean)
      .some((value) => value!.toLocaleLowerCase().includes(keyword)),
  );
});
const visibleFilteredSelectedMembers = computed(() =>
  filteredSelectedMembers.value.slice(0, 100),
);
const filteredSelectedCandidates = computed(() => {
  const keyword = selectedCandidateSearch.value.trim().toLocaleLowerCase();
  if (!keyword) return selectedCandidates.value;
  return selectedCandidates.value.filter((user) =>
    [user.nickname, user.username, user.email]
      .filter(Boolean)
      .some((value) => value!.toLocaleLowerCase().includes(keyword)),
  );
});
const visibleFilteredSelectedCandidates = computed(() =>
  filteredSelectedCandidates.value.slice(0, 100),
);
const candidateTabLabel = computed(() => {
  if (!candidatePageData.value.total) return '添加用户';
  return `添加用户（${candidatePageData.value.total}）`;
});
const currentMemberPageSelected = computed(
  () =>
    members.value.length > 0 &&
    members.value.every((user) =>
      selectedMemberIds.value.includes(user.userId),
    ),
);
const currentMemberPagePartiallySelected = computed(
  () =>
    members.value.some((user) =>
      selectedMemberIds.value.includes(user.userId),
    ) && !currentMemberPageSelected.value,
);
const currentPageSelected = computed(
  () =>
    candidates.value.length > 0 &&
    candidates.value.every((user) =>
      selectedCandidateIds.value.includes(user.userId),
    ),
);
const currentPagePartiallySelected = computed(
  () =>
    candidates.value.some((user) =>
      selectedCandidateIds.value.includes(user.userId),
    ) && !currentPageSelected.value,
);
const candidateEmptyText = computed(() => {
  if (candidateLoading.value) return '正在查找用户';
  if (candidateSearch.value.trim()) return '没有可添加的匹配用户';
  return '没有可添加的用户';
});

/** 打开指定用户组，并分别分页加载组内成员和候选用户。 */
async function open(id: string) {
  memberRequestSequence += 1;
  candidateRequestSequence += 1;
  if (memberSearchTimer) clearTimeout(memberSearchTimer);
  if (candidateSearchTimer) clearTimeout(candidateSearchTimer);
  userGroupId.value = id;
  activeTab.value = 'members';
  memberSearch.value = '';
  candidateSearch.value = '';
  selectedMemberSearch.value = '';
  selectedCandidateSearch.value = '';
  memberFailed.value = false;
  candidateFailed.value = false;
  memberSearchPending.value = false;
  candidateSearchPending.value = false;
  membersLoaded.value = false;
  candidatesLoaded.value = false;
  selectedMembers.value = [];
  selectedCandidates.value = [];
  setMemberPageData({ current: 1, total: 0 });
  setCandidatePageData({ current: 1, total: 0 });
  visible.value = true;
  await loadMembers(true);
}

/** 判断成员是否已跨页选中。 */
function isMemberSelected(userId: string) {
  return selectedMemberIds.value.includes(userId);
}

/** 切换单个成员。 */
function toggleMember(user: UserGroupMemberInfo & Record<string, unknown>) {
  if (isMemberSelected(user.userId)) {
    selectedMembers.value = selectedMembers.value.filter(
      (member) => member.userId !== user.userId,
    );
    return;
  }
  if (selectedMembers.value.length >= maxManualSelection) {
    notify(
      'warning',
      `最多手动选择 ${maxManualSelection} 人，请使用搜索缩小范围`,
    );
    return;
  }
  selectedMembers.value = [...selectedMembers.value, user];
}

/** 选择或取消选择当前组成员页。 */
function toggleCurrentMemberPage(value: boolean | string | number) {
  const selectedById = new Map(
    selectedMembers.value.map((user) => [user.userId, user]),
  );
  if (value) {
    for (const user of members.value) {
      if (selectedById.size >= maxManualSelection) break;
      selectedById.set(user.userId, user);
    }
  } else {
    for (const user of members.value) selectedById.delete(user.userId);
  }
  selectedMembers.value = [...selectedById.values()];
}

/** 在查询输入期间防抖，避免每个字符都请求服务端。 */
function searchMembers() {
  if (memberSearchTimer) clearTimeout(memberSearchTimer);
  memberRequestSequence += 1;
  memberSearchPending.value = true;
  memberFailed.value = false;
  members.value = [];
  setMemberPageData({ current: 1, total: 0 });
  memberSearchTimer = setTimeout(() => {
    void loadMembers(true);
  }, 250);
}

/** 加载当前筛选和分页下的组内成员。 */
async function loadMembers(withCount = false) {
  const sequence = ++memberRequestSequence;
  memberLoading.value = true;
  memberFailed.value = false;
  try {
    const result = await api('/sys/group/member-list', {
      userGroupId: userGroupId.value,
      search: memberSearch.value,
      limit: memberPageRange.value,
      withCount,
    });
    if (sequence !== memberRequestSequence) return;
    members.value = result.list.map((user) => ({ ...user }));
    membersLoaded.value = true;
    if (withCount) {
      setMemberPageData({ total: result.count });
      const lastPage = Math.max(
        1,
        Math.ceil(result.count / memberPageData.value.size),
      );
      if (memberPageData.value.current > lastPage) {
        setMemberPageData({ current: lastPage });
        await loadMembers();
        return;
      }
    }
    memberSearchPending.value = false;
  } catch {
    if (sequence !== memberRequestSequence) return;
    members.value = [];
    memberFailed.value = true;
    memberSearchPending.value = false;
  } finally {
    if (sequence === memberRequestSequence) memberLoading.value = false;
  }
}

/** 在查询输入期间防抖，查询变更后清空跨条件选择。 */
function searchCandidates() {
  if (candidateSearchTimer) clearTimeout(candidateSearchTimer);
  candidateRequestSequence += 1;
  candidateSearchPending.value = true;
  candidateFailed.value = false;
  candidates.value = [];
  setCandidatePageData({ current: 1, total: 0 });
  candidateSearchTimer = setTimeout(() => {
    void loadCandidates(true);
  }, 250);
}

/** 加载未加入本组的用户候选项，跨页保留已选择账号。 */
async function loadCandidates(withCount = false) {
  const sequence = ++candidateRequestSequence;
  candidateLoading.value = true;
  candidateFailed.value = false;
  try {
    const result = await api('/sys/group/user-search', {
      userGroupId: userGroupId.value,
      search: candidateSearch.value,
      limit: candidatePageRange.value,
      withCount,
    });
    if (sequence !== candidateRequestSequence) return;
    candidates.value = result.list.map((user) => ({ ...user }));
    candidatesLoaded.value = true;
    if (withCount) {
      setCandidatePageData({ total: result.count });
      const lastPage = Math.max(
        1,
        Math.ceil(result.count / candidatePageData.value.size),
      );
      if (candidatePageData.value.current > lastPage) {
        setCandidatePageData({ current: lastPage });
        await loadCandidates();
        return;
      }
    }
    candidateSearchPending.value = false;
  } catch {
    if (sequence !== candidateRequestSequence) return;
    candidates.value = [];
    setCandidatePageData({ total: 0 });
    candidateFailed.value = true;
    candidateSearchPending.value = false;
  } finally {
    if (sequence === candidateRequestSequence) candidateLoading.value = false;
  }
}

/** 判断某个候选用户是否已在跨页选择中。 */
function isCandidateSelected(userId: string) {
  return selectedCandidateIds.value.includes(userId);
}

/** 切换一个候选用户的选择状态。 */
function toggleCandidate(user: UserGroupMemberInfo & Record<string, unknown>) {
  if (isCandidateSelected(user.userId)) {
    selectedCandidates.value = selectedCandidates.value.filter(
      (item) => item.userId !== user.userId,
    );
    return;
  }
  if (selectedCandidates.value.length >= maxManualSelection) {
    notify(
      'warning',
      `最多手动选择 ${maxManualSelection} 人，请使用搜索缩小范围`,
    );
    return;
  }
  selectedCandidates.value = [...selectedCandidates.value, user];
}

/** 选择或取消选择当前候选页。 */
function toggleCurrentPage(selected: boolean | string | number) {
  const selectedById = new Map(
    selectedCandidates.value.map((user) => [user.userId, user]),
  );
  if (selected) {
    for (const user of candidates.value) {
      if (selectedById.size >= maxManualSelection) break;
      selectedById.set(user.userId, user);
    }
  } else {
    for (const user of candidates.value) selectedById.delete(user.userId);
  }
  selectedCandidates.value = [...selectedById.values()];
}

/** 批量添加当前选择的用户。 */
async function addSelectedCandidates() {
  const userIds = selectedCandidateIds.value;
  if (!userIds.length || saving.value) return;
  await persistMembers({ addUserIds: userIds });
}

/** 确认后由服务端按当前查询条件加入所有匹配用户。 */
async function addAllMatching() {
  if (
    saving.value ||
    candidateSearchPending.value ||
    candidateFailed.value ||
    !candidatePageData.value.total
  )
    return;
  const total = candidatePageData.value.total;
  const search = candidateSearch.value;
  await confirm({
    title: `将 ${total} 个匹配用户加入用户组？`,
    message: '系统将按当前搜索条件加入所有匹配的启用用户。',
    opt: { confirmButtonText: '加入用户' },
    async confirmCallback() {
      await persistMembers({ addMatchingSearch: search });
    },
  });
}

/** 移除当前页所选成员。 */
async function removeSelectedMembers() {
  const userIds = selectedMemberIds.value;
  if (!userIds.length || saving.value) return;
  await confirm({
    title: `从用户组移除 ${userIds.length} 人？`,
    async confirmCallback() {
      await persistMembers({ removeUserIds: userIds });
    },
  });
}

/** 保存成员差量并刷新当前视图和用户组成员数。 */
async function persistMembers(change: {
  addUserIds?: string[];
  removeUserIds?: string[];
  addMatchingSearch?: string;
}) {
  saving.value = true;
  try {
    const group = await api('/sys/group/member-save', {
      userGroupId: userGroupId.value,
      ...change,
    });
    if (change.removeUserIds?.length) {
      const removedIds = new Set(change.removeUserIds);
      selectedMembers.value = selectedMembers.value.filter(
        (user) => !removedIds.has(user.userId),
      );
    }
    selectedCandidates.value = [];
    selectedCandidateSearch.value = '';
    await Promise.all([loadMembers(true), loadCandidates(true)]);
    notify('success', `已更新用户组成员，共 ${group.memberCount} 人`);
    emit('saved');
  } finally {
    saving.value = false;
  }
}

/** 切换视图时只请求对应列表。 */
async function changeTab() {
  if (
    activeTab.value === 'members' &&
    !membersLoaded.value &&
    !memberFailed.value
  ) {
    await loadMembers(true);
  }
  if (
    activeTab.value === 'candidates' &&
    !candidatesLoaded.value &&
    !candidateFailed.value
  ) {
    await loadCandidates(true);
  }
}

defineExpose({ open });
</script>
