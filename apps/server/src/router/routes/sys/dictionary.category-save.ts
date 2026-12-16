import { adminPermissionKey } from '@repo/shared/permission';
import { saveDictionaryCategory } from '@/hooks/dictionaries.js';
import { routerHandler } from '@/router/utils.js';
import { dictionaryCodeSchema, dictionaryIdSchema } from './dictionary.schema.js';

const { api } = routerHandler({
  url: '/sys/dictionary/category-save',
  method: 'POST',
  permission: adminPermissionKey('actions.dictionary.edit'),
  schema: {
    body: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: dictionaryIdSchema,
        parentId: { anyOf: [dictionaryIdSchema, { type: 'null' }] },
        code: { anyOf: [dictionaryCodeSchema, { type: 'null' }] },
        name: { type: 'string', minLength: 1, maxLength: 100 },
        remark: { type: 'string', maxLength: 500 },
        sort: { type: 'integer', minimum: 0, maximum: 2147483647 },
      },
      required: ['name', 'sort'],
    },
  },
  handler: async ({ body, operator }) => {
    await saveDictionaryCategory(body, operator);
    return 'ok';
  },
});

export default api;
