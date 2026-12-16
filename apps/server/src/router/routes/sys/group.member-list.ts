import { listUserGroupMembers } from '@/hooks/groups.js';
import { routerHandler } from '@/router/utils.js';
import { adminPermissionKey } from '@repo/shared/permission';

const { api } = routerHandler({
  url: '/sys/group/member-list',
  method: 'POST',
  permission: adminPermissionKey('pages.sys.sys.group'),
  handler: async ({ body }) =>
    await listUserGroupMembers(
      body.userGroupId,
      body.search,
      body.limit,
      body.withCount,
    ),
});

export default api;
