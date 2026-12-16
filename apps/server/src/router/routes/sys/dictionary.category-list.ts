import { adminPermissionKey } from '@repo/shared/permission';
import { listDictionaryCategories } from '@/hooks/dictionaries.js';
import { routerHandler } from '@/router/utils.js';

const { api } = routerHandler({
  url: '/sys/dictionary/category-list',
  method: 'POST',
  permission: adminPermissionKey('pages.sys.sys.dictionary'),
  handler: async () => await listDictionaryCategories(),
});

export default api;
