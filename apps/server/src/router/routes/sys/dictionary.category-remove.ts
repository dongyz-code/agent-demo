import { adminPermissionKey } from '@repo/shared/permission';
import { removeDictionaryCategory } from '@/hooks/dictionaries.js';
import { routerHandler } from '@/router/utils.js';
import { dictionaryIdSchema } from './dictionary.schema.js';

const { api } = routerHandler({
  url: '/sys/dictionary/category-remove',
  method: 'POST',
  permission: adminPermissionKey('actions.dictionary.delete'),
  schema: {
    body: {
      type: 'object',
      additionalProperties: false,
      properties: { id: dictionaryIdSchema },
      required: ['id'],
    },
  },
  handler: async ({ body }) => {
    await removeDictionaryCategory(body.id);
    return 'ok';
  },
});

export default api;
