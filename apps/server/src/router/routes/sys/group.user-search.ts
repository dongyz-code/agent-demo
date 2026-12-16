import { searchUserGroupCandidates } from '@/hooks/groups.js';
import { routerHandler } from '@/router/utils.js';
import { adminPermissionKey } from '@repo/shared/permission';

const { api } = routerHandler({
  url: '/sys/group/user-search',
  method: 'POST',
  permission: adminPermissionKey('actions.group.member'),
  handler: async ({ body }) =>
    await searchUserGroupCandidates(
      body.userGroupId,
      body.search,
      body.limit,
      body.withCount,
    ),
});

export default api;
