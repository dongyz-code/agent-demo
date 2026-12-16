import { basename, extname } from 'node:path';
import { adminPermissionKey } from '@repo/shared/permission';

import { ROOT_ERROR } from '@/configs/index.js';
import { importDictionaryItemsWorkbook } from '@/hooks/dictionary-xlsx.js';
import { routerHandler } from '@/router/utils.js';
import { adminPermissionRouteConfigKey } from '@/router/permission.js';
import type {
  FastifyReply,
  FastifyRequest,
  RouteOptions,
} from '@repo/utils-node';
import type { Routes } from '@/types/index.js';

/** multipart 上传改为文件流处理，不经过普通 JSON route handler。 */
const route: RouteOptions = {
  method: 'POST',
  url: '/sys/dictionary/import',
  config: {
    [adminPermissionRouteConfigKey]: adminPermissionKey(
      'actions.dictionary.edit',
    ),
  } as unknown as RouteOptions['config'],
  handler: async (request, reply) => {
    await importDictionaryRequest(request, reply);
  },
};

async function importDictionaryRequest(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.isMultipart())
    throw new ROOT_ERROR('非法参数', '请上传 Excel 文件');
  const dictionaryId = (request.query as { dictionaryId?: unknown })
    .dictionaryId;
  if (
    typeof dictionaryId !== 'string' ||
    !/^[\da-f-]{36}$/i.test(dictionaryId)
  ) {
    throw new ROOT_ERROR('非法参数', '字典标识无效');
  }
  const file = await request.file({
    limits: { files: 1, fileSize: 25 * 1024 * 1024 },
  });
  if (!file) throw new ROOT_ERROR('非法参数', '请选择 Excel 文件');
  if (extname(basename(file.filename)).toLowerCase() !== '.xlsx') {
    file.file.resume();
    throw new ROOT_ERROR('非法参数', '仅支持 .xlsx 格式');
  }
  const auth = request.auth as
    | { type?: string; token?: { user_id?: string } }
    | undefined;
  const result = await importDictionaryItemsWorkbook(
    dictionaryId,
    file.file,
    auth?.type === 'jwt' ? (auth.token?.user_id ?? '') : '',
  );
  return reply.send(result);
}

export default route as Routes['/sys/dictionary/import'];
