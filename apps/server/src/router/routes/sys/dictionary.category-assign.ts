import { adminPermissionKey } from '@repo/shared/permission';
import { setDictionaryCategory } from '@/hooks/dictionaries.js';
import { routerHandler } from '@/router/utils.js';
import { dictionaryIdSchema } from './dictionary.schema.js';

const { api } = routerHandler({
  url: '/sys/dictionary/category-assign',
  method: 'POST',
  permission: adminPermissionKey('actions.dictionary.edit'),
  schema: {
    body: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dictionaryId: dictionaryIdSchema,
        categoryId: { type: 'string', format: 'uuid' },
      },
      required: ['dictionaryId'],
    },
  },
  handler: async ({ body, operator }) => {
    await setDictionaryCategory(body.dictionaryId, body.categoryId, operator);
    return 'ok';
  },
});

export default api;
