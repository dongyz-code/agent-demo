import { adminPermissionKey } from '@repo/shared/permission';
import { listDictionaryTree } from '@/hooks/dictionaries.js';
import { routerHandler } from '@/router/utils.js';

const { api } = routerHandler({
  url: '/sys/dictionary/tree',
  method: 'POST',
  permission: adminPermissionKey('pages.sys.sys.dictionary'),
  handler: async () => await listDictionaryTree(),
});

export default api;
