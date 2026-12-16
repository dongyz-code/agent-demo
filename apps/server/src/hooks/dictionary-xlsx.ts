import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import type { Readable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import ExcelJS from 'exceljs';
import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm';

import { ROOT_ERROR } from '@/configs/index.js';
import { db, schemas } from '@/database/index.js';
import {
  clearDictionaryOptionCache,
  lockDictionaryForWrite,
} from './dictionaries.js';
import type { DictionaryTagType } from '@repo/types';

const items = schemas.dictionary_item;
const maxImportBytes = 25 * 1024 * 1024;
const maxImportRows = 20_000;
const batchSize = 250;
const headers = [
  '字典项ID',
  '操作',
  '标签',
  '字典值',
  '回显样式',
  '是否默认',
  '排序',
  '启用',
  '备注',
];

type DictionaryXlsxOperation = '新增' | '更新' | '删除';

/** 回显样式的 Excel 展示值与枚举双向映射；导入同时接受英文枚举。 */
const tagTypeLabels: Record<DictionaryTagType, string> = {
  default: '默认',
  blue: '蓝色',
  green: '绿色',
  orange: '橙色',
  red: '红色',
};

interface StagedDictionaryItem {
  rowNumber: number;
  id: string;
  operation: DictionaryXlsxOperation;
  label: string;
  value: string;
  tagType: DictionaryTagType;
  isDefault: boolean;
  sort: number;
  enabled: boolean;
  remark: string;
}

/** 创建字典项 XLSX 导出流；数据库每次只读取一页。 */
export function createDictionaryItemsWorkbook(dictionaryId: string) {
  const output = new PassThrough();
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: output,
    useSharedStrings: false,
    useStyles: false,
  });
  const worksheet = workbook.addWorksheet('字典项');
  worksheet.columns = [
    { header: headers[0], key: 'id', width: 38 },
    { header: headers[1], key: 'operation', width: 12 },
    { header: headers[2], key: 'label', width: 28 },
    { header: headers[3], key: 'value', width: 28 },
    { header: headers[4], key: 'tagType', width: 12 },
    { header: headers[5], key: 'isDefault', width: 12 },
    { header: headers[6], key: 'sort', width: 12 },
    { header: headers[7], key: 'enabled', width: 12 },
    { header: headers[8], key: 'remark', width: 48 },
  ];
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];
  worksheet.addRow(headers).commit();

  void (async () => {
    try {
      let last: { sort: number; createdAt: Date; id: string } | undefined;
      while (true) {
        const page = await db
          .select({
            id: items.id,
            label: items.label,
            value: items.value,
            tagType: items.tag_type,
            isDefault: items.is_default,
            sort: items.sort,
            createdAt: items.create_timestamp,
            enabled: items.enabled,
            remark: items.remark,
          })
          .from(items)
          .where(
            and(
              eq(items.dictionary_id, dictionaryId),
              last
                ? or(
                    sql`${items.sort} > ${last.sort}`,
                    and(
                      eq(items.sort, last.sort),
                      sql`${items.create_timestamp} > ${last.createdAt}`,
                    ),
                    and(
                      eq(items.sort, last.sort),
                      eq(items.create_timestamp, last.createdAt),
                      sql`${items.id} > ${last.id}`,
                    ),
                  )
                : undefined,
            ),
          )
          .orderBy(asc(items.sort), asc(items.create_timestamp), asc(items.id))
          .limit(batchSize);
        if (!page.length) break;
        for (const item of page) {
          worksheet
            .addRow({
              ...item,
              operation: '更新',
              tagType: formatTagType(item.tagType),
              isDefault: item.isDefault ? '是' : '否',
              enabled: item.enabled ? '是' : '否',
            })
            .commit();
        }
        const end = page[page.length - 1]!;
        last = { sort: end.sort, createdAt: end.createdAt, id: end.id };
        if (page.length < batchSize) break;
      }
      worksheet.commit();
      await workbook.commit();
    } catch (error) {
      output.destroy(error instanceof Error ? error : new Error(String(error)));
    }
  })();

  return output;
}

/** 流式校验并导入 XLSX；任意行失败都会回滚整次写入。 */
export async function importDictionaryItemsWorkbook(
  dictionaryId: string,
  source: Readable,
  operator: string,
) {
  const directory = await mkdtemp(join(tmpdir(), 'dictionary-xlsx-'));
  const inputPath = join(directory, 'input.xlsx');
  const stagePath = join(directory, 'items.ndjson');
  const input = createWriteStream(inputPath, { flags: 'wx' });
  let size = 0;
  const sizeLimitError = new ROOT_ERROR('非法参数', 'Excel 文件不能超过 25 MB');
  source.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > maxImportBytes) source.destroy(sizeLimitError);
  });

  try {
    await pipeline(source, input);
    if (!size) throw new ROOT_ERROR('非法参数', 'Excel 文件为空');
    const stage = createWriteStream(stagePath, { flags: 'wx' });
    const workbook = new ExcelJS.stream.xlsx.WorkbookReader(inputPath, {
      worksheets: 'emit',
      sharedStrings: 'cache',
      hyperlinks: 'ignore',
      styles: 'ignore',
    });
    const ids = new Set<string>();
    const values = new Set<string>();
    let lineCount = 0;
    let worksheetCount = 0;

    try {
      for await (const worksheet of workbook) {
        worksheetCount += 1;
        if (worksheetCount > 1) {
          throw new ROOT_ERROR(
            '非法参数',
            '工作表名称必须为“字典项”，且只能有一个工作表',
          );
        }
        let sawHeader = false;
        for await (const row of worksheet) {
          if (row.number > maxImportRows + 1) {
            throw new ROOT_ERROR(
              '非法参数',
              `最多导入 ${maxImportRows} 条字典项`,
            );
          }
          const cells = Array.from({ length: headers.length }, (_, index) =>
            readCellText(row.getCell(index + 1)),
          );
          if (row.cellCount > headers.length) {
            throw new ROOT_ERROR(
              '非法参数',
              `第 ${row.number} 行包含模板以外的列`,
            );
          }
          if (!sawHeader) {
            if (cells.some((value, index) => value !== headers[index])) {
              throw new ROOT_ERROR(
                '非法参数',
                `第 ${row.number} 行列名不正确，请使用系统导出的 Excel 模板`,
              );
            }
            sawHeader = true;
            continue;
          }
          if (cells.every((value) => !value.trim())) continue;
          const item = parseImportRow(cells, row.number);
          if (item.id) {
            if (ids.has(item.id)) {
              throw new ROOT_ERROR(
                '非法参数',
                `第 ${row.number} 行字典项 ID 在文件内重复`,
              );
            }
            ids.add(item.id);
          }
          if (item.operation !== '删除') {
            if (values.has(item.value)) {
              throw new ROOT_ERROR(
                '非法参数',
                `第 ${row.number} 行字典值“${item.value}”在文件内重复`,
              );
            }
            values.add(item.value);
          }
          lineCount += 1;
          if (!stage.write(`${JSON.stringify(item)}\n`))
            await once(stage, 'drain');
        }
        if (!sawHeader) throw new ROOT_ERROR('非法参数', 'Excel 工作表为空');
      }
      if (worksheetCount !== 1)
        throw new ROOT_ERROR('非法参数', 'Excel 中没有可导入的字典项工作表');
      stage.end();
      await finished(stage);
    } catch (error) {
      stage.destroy();
      throw error;
    }

    const result = await persistStagedItems(dictionaryId, stagePath, operator);
    await clearDictionaryOptionCache(dictionaryId);
    return { ...result, rows: lineCount };
  } catch (error) {
    if (source.destroyed && size > maxImportBytes) throw sizeLimitError;
    throw error;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** 数据库中的回显样式兜底为中文展示值，避免历史脏数据导出空列。 */
function formatTagType(tagType: string): string {
  const label = tagTypeLabels[tagType as DictionaryTagType];
  if (label) {
    return label;
  }
  return tagTypeLabels.default;
}

/** 解析回显样式单元格：空值归为默认样式，接受中文色名或英文枚举。 */
function parseTagTypeCell(cell: string, rowNumber: number): DictionaryTagType {
  const value = cell.trim();
  if (!value) {
    return 'default';
  }
  const lowerValue = value.toLocaleLowerCase();
  for (const [tagType, label] of Object.entries(tagTypeLabels)) {
    if (value === label || lowerValue === tagType) {
      return tagType as DictionaryTagType;
    }
  }
  throw new ROOT_ERROR(
    '非法参数',
    `第 ${rowNumber} 行回显样式必须为 默认/蓝色/绿色/橙色/红色 之一`,
  );
}

/** 解析是否默认单元格：空值视为非默认，填写的值只能是“是”或“否”。 */
function parseIsDefaultCell(cell: string, rowNumber: number): boolean {
  const value = cell.trim().toLocaleLowerCase();
  if (!value) {
    return false;
  }
  if (value === '是' || value === 'true' || value === '1') {
    return true;
  }
  if (value === '否' || value === 'false' || value === '0') {
    return false;
  }
  throw new ROOT_ERROR(
    '非法参数',
    `第 ${rowNumber} 行是否默认需填写“是”或“否”`,
  );
}

/** 按 Excel 行号解析可新增、编辑或显式删除的字典项。 */
function parseImportRow(
  cells: string[],
  rowNumber: number,
): StagedDictionaryItem {
  const [
    id,
    operationCell,
    labelCell,
    valueCell,
    tagTypeCell,
    isDefaultCell,
    sortCell,
    enabledCell,
    remarkCell,
  ] = cells;
  const operation = operationCell.trim() || (id.trim() ? '更新' : '新增');
  if (operation !== '新增' && operation !== '更新' && operation !== '删除') {
    throw new ROOT_ERROR(
      '非法参数',
      `第 ${rowNumber} 行操作必须为“新增”“更新”或“删除”`,
    );
  }
  const itemId = id.trim();
  if (operation === '新增' && itemId) {
    throw new ROOT_ERROR(
      '非法参数',
      `第 ${rowNumber} 行新增操作的字典项 ID 必须留空`,
    );
  }
  if ((operation === '更新' || operation === '删除') && !itemId) {
    throw new ROOT_ERROR(
      '非法参数',
      `第 ${rowNumber} 行${operation}操作需要字典项 ID`,
    );
  }
  if (operation === '删除') {
    return {
      rowNumber,
      id: itemId,
      operation,
      label: '',
      value: '',
      tagType: 'default',
      isDefault: false,
      sort: 0,
      enabled: false,
      remark: '',
    };
  }
  const label = labelCell.trim();
  const value = valueCell.trim();
  if (!label || !value)
    throw new ROOT_ERROR('非法参数', `第 ${rowNumber} 行标签和值不能为空`);
  if (label.length > 100 || value.length > 100 || remarkCell.length > 500) {
    throw new ROOT_ERROR('非法参数', `第 ${rowNumber} 行内容超过字段长度限制`);
  }
  if (!/^\d+$/.test(sortCell.trim())) {
    throw new ROOT_ERROR('非法参数', `第 ${rowNumber} 行排序必须是非负整数`);
  }
  const sort = Number(sortCell);
  if (!Number.isSafeInteger(sort) || sort > 2_147_483_647) {
    throw new ROOT_ERROR('非法参数', `第 ${rowNumber} 行排序超出范围`);
  }
  const enabledCellValue = enabledCell.trim().toLocaleLowerCase();
  let enabled: boolean;
  if (
    enabledCellValue === '是' ||
    enabledCellValue === 'true' ||
    enabledCellValue === '1'
  ) {
    enabled = true;
  } else if (
    enabledCellValue === '否' ||
    enabledCellValue === 'false' ||
    enabledCellValue === '0'
  ) {
    enabled = false;
  } else {
    throw new ROOT_ERROR(
      '非法参数',
      `第 ${rowNumber} 行启用状态需填写“是”或“否”`,
    );
  }
  return {
    rowNumber,
    id: itemId,
    operation,
    label,
    value,
    tagType: parseTagTypeCell(tagTypeCell, rowNumber),
    isDefault: parseIsDefaultCell(isDefaultCell, rowNumber),
    sort,
    enabled,
    remark: remarkCell.trim(),
  };
}

/** 避免公式、日期、错误和富文本值被静默转成业务字段。 */
function readCellText(cell: ExcelJS.Cell): string {
  if (cell.type === ExcelJS.ValueType.Null) return '';
  if (
    cell.type !== ExcelJS.ValueType.String &&
    cell.type !== ExcelJS.ValueType.Number
  ) {
    throw new ROOT_ERROR(
      '非法参数',
      `第 ${cell.row} 行包含不支持的 Excel 单元格类型`,
    );
  }
  return String(cell.value ?? '');
}

/** 先校验所属字典与唯一键，再用小批次 upsert/delete 写入同一个事务。 */
async function persistStagedItems(
  dictionaryId: string,
  stagePath: string,
  operator: string,
) {
  const targetRows: StagedDictionaryItem[] = [];
  const savedInput = createInterface({
    input: createReadStream(stagePath),
    crlfDelay: Infinity,
  });
  let created = 0;
  let updated = 0;
  let deleted = 0;
  await db.transaction(async (tx) => {
    await lockDictionaryForWrite(tx, dictionaryId);
    for await (const line of savedInput) {
      const row = JSON.parse(line) as StagedDictionaryItem;
      if (row.id) targetRows.push(row);
    }
    for (let start = 0; start < targetRows.length; start += batchSize) {
      const batch = targetRows.slice(start, start + batchSize);
      const found = await tx
        .select({ id: items.id })
        .from(items)
        .where(
          and(
            eq(items.dictionary_id, dictionaryId),
            inArray(
              items.id,
              batch.map((row) => row.id),
            ),
          ),
        );
      const foundIds = new Set(found.map((row) => row.id));
      const missing = batch.find((row) => !foundIds.has(row.id));
      if (missing) {
        throw new ROOT_ERROR(
          '非法参数',
          `第 ${missing.rowNumber} 行字典项 ID 不属于当前字典`,
        );
      }
    }
    const removals = targetRows.filter((row) => row.operation === '删除');
    for (let start = 0; start < removals.length; start += batchSize) {
      await tx.delete(items).where(
        and(
          eq(items.dictionary_id, dictionaryId),
          inArray(
            items.id,
            removals.slice(start, start + batchSize).map((row) => row.id),
          ),
        ),
      );
    }
    const updates = targetRows.filter((row) => row.operation === '更新');
    for (let start = 0; start < updates.length; start += batchSize) {
      const batch = updates.slice(start, start + batchSize);
      for (const row of batch) {
        await tx
          .update(items)
          .set({ value: `__dictionary_import_${randomUUID()}` })
          .where(
            and(eq(items.id, row.id), eq(items.dictionary_id, dictionaryId)),
          );
      }
    }

    const actions: StagedDictionaryItem[] = [];
    const input = createInterface({
      input: createReadStream(stagePath),
      crlfDelay: Infinity,
    });
    for await (const line of input) {
      const row = JSON.parse(line) as StagedDictionaryItem;
      if (row.operation === '删除') {
        deleted += 1;
        continue;
      }
      actions.push(row);
      if (actions.length < batchSize) continue;
      const result = await writeItemBatch(
        tx,
        dictionaryId,
        actions.splice(0),
        operator,
      );
      created += result.created;
      updated += result.updated;
    }
    if (actions.length) {
      const result = await writeItemBatch(tx, dictionaryId, actions, operator);
      created += result.created;
      updated += result.updated;
    }
    await normalizeImportedDefaults(tx, dictionaryId);
  });
  return { created, updated, deleted };
}

/** 归一导入产生的默认项：同字典多行标默认时仅保留 sort 最小（并列取 id 最小）的一条。 */
async function normalizeImportedDefaults(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  dictionaryId: string,
) {
  const [kept] = await tx
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.dictionary_id, dictionaryId), eq(items.is_default, true)))
    .orderBy(asc(items.sort), asc(items.id))
    .limit(1);
  if (!kept) {
    return;
  }
  await tx
    .update(items)
    .set({ is_default: false })
    .where(
      and(
        eq(items.dictionary_id, dictionaryId),
        eq(items.is_default, true),
        ne(items.id, kept.id),
      ),
    );
}

/** 写入一批行，并把冲突错误映射回源文件行号。 */
async function writeItemBatch(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  dictionaryId: string,
  rows: StagedDictionaryItem[],
  operator: string,
) {
  const now = new Date();
  const saves = rows.filter((row) => row.operation !== '删除');
  const removals = rows.filter((row) => row.operation === '删除');
  if (saves.length) {
    const existingValues = await tx
      .select({ id: items.id, value: items.value })
      .from(items)
      .where(
        and(
          eq(items.dictionary_id, dictionaryId),
          inArray(
            items.value,
            saves.map((row) => row.value),
          ),
        ),
      );
    const byValue = new Map(existingValues.map((row) => [row.value, row.id]));
    const targetIds = new Set(
      saves.filter((row) => row.id).map((row) => row.id),
    );
    const conflict = saves.find((row) => {
      const currentId = byValue.get(row.value);
      return currentId && currentId !== row.id && !targetIds.has(currentId);
    });
    if (conflict)
      throw new ROOT_ERROR(
        '非法参数',
        `第 ${conflict.rowNumber} 行字典值“${conflict.value}”已存在`,
      );
    await tx
      .insert(items)
      .values(
        saves.map((row) => ({
          id: row.id || randomUUID(),
          dictionary_id: dictionaryId,
          label: row.label,
          value: row.value,
          tag_type: row.tagType,
          is_default: row.isDefault,
          sort: row.sort,
          enabled: row.enabled,
          remark: row.remark,
          create_user_id: operator,
          create_timestamp: now,
          last_update_user_id: operator,
          last_update_timestamp: now,
        })),
      )
      .onConflictDoUpdate({
        target: items.id,
        set: {
          label: sql`excluded.label`,
          value: sql`excluded.value`,
          tag_type: sql`excluded.tag_type`,
          is_default: sql`excluded.is_default`,
          sort: sql`excluded.sort`,
          enabled: sql`excluded.enabled`,
          remark: sql`excluded.remark`,
          last_update_user_id: operator,
          last_update_timestamp: now,
        },
      });
  }
  return {
    created: saves.filter((row) => row.operation === '新增').length,
    updated: saves.filter((row) => row.operation === '更新').length,
    deleted: removals.length,
  };
}
