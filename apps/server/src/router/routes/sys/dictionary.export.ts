import { adminPermissionKey } from '@repo/shared/permission';

import { ROOT_ERROR } from '@/configs/index.js';
import { createDictionaryItemsWorkbook } from '@/hooks/dictionary-xlsx.js';
import { routerHandler } from '@/router/utils.js';
import { adminPermissionRouteConfigKey } from '@/router/permission.js';
import type {
  FastifyReply,
  FastifyRequest,
  RouteOptions,
} from '@repo/utils-node';
import type { Routes } from '@/types/index.js';

/** XLSX 响应直接发送流，避免通用 JSON envelope 与整文件缓冲。 */
const route: RouteOptions = {
  method: 'GET',
  url: '/sys/dictionary/export',
  config: {
    [adminPermissionRouteConfigKey]: adminPermissionKey(
      'pages.sys.sys.dictionary',
    ),
  } as unknown as RouteOptions['config'],
  handler: async (request, reply) =>
    await exportDictionaryItems(request, reply),
};

async function exportDictionaryItems(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const dictionaryId = (request.query as { dictionaryId?: unknown })
    .dictionaryId;
  if (
    typeof dictionaryId !== 'string' ||
    !/^[\da-f-]{36}$/i.test(dictionaryId)
  ) {
    throw new ROOT_ERROR('非法参数', '字典标识无效');
  }
  reply.header(
    'content-type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  reply.header(
    'content-disposition',
    `attachment; filename="dictionary-items-${dictionaryId}.xlsx"`,
  );
  return reply.send(createDictionaryItemsWorkbook(dictionaryId));
}

export default route as Routes['/sys/dictionary/export'];
