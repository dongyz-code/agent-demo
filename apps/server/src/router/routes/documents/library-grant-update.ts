import { updateLibraryGrants } from '@/hooks/documents/library-grant.js';
import { routerHandler } from '@/router/utils.js';
import { adminPermissionKey } from '@repo/shared/permission';

const { api } = routerHandler({
  url: '/documents/library-grant-update',
  method: 'POST',
  permission: adminPermissionKey('actions.documents.library-grant'),
  handler: async ({ body, __token }) => {
    await updateLibraryGrants(body.libraryId, body, __token.user_id);
    return { ok: true as const };
  },
});

export default api;
