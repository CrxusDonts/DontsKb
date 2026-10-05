import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { inflateRawSync } from 'node:zlib';

import { extractPlainText, fromMarkdown } from '@dontskb/editor';
import { strFromU8 } from 'fflate';
import { z } from 'zod';

import { validateAssetUpload, type AllowedAssetMimeType } from '../../assets/domain/asset';

export const MAX_IMPORT_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_IMPORT_INFLATED_BYTES = 64 * 1024 * 1024;
export const MAX_IMPORT_MARKDOWN_BYTES = 8 * 1024 * 1024;
export const MAX_IMPORT_DOCUMENTS = 100;
export const MAX_IMPORT_ASSETS = 100;
export const MAX_IMPORT_ARCHIVE_ENTRIES = 300;

export class ImportArchiveInvalidError extends Error {
  constructor(detail: string) {
    super(detail);
  }
}

export class ImportFilesRequiredError extends Error {
  constructor() {
    super('请在 multipart 的 files 字段中选择文件。');
  }
}

export class ImportLimitExceededError extends Error {
  constructor(detail: string) {
    super(detail);
  }
}

export type ImportSourceFile = {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
};

export type ParsedImportDocument = {
  sourceId?: string;
  sourceKey: string;
  parentSourceKey: string | null;
  sourcePath: string;
  path: string;
  parentPath: string | null;
  displayPath: string;
  title: string;
  tags: readonly string[];
  markdown: string;
  sortOrder?: string;
  manualSortOrder?: boolean;
};

export type ParsedImportAsset = {
  sourceId?: string;
  sourcePath: string;
  filename: string;
  mimeType: AllowedAssetMimeType;
  bytes: Uint8Array;
};

export type ImportWarning = { path: string; message: string };

export type ParsedWorkspaceImport = {
  documents: readonly ParsedImportDocument[];
  assets: readonly ParsedImportAsset[];
  warnings: readonly ImportWarning[];
};

type ZipEntry = { path: string; bytes: Uint8Array };

const manifestSchema = z.object({
  formatVersion: z.literal(1),
  createdAt: z.string().optional(),
  documents: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      parentId: z.uuid().nullable(),
      sortOrder: z.string().min(1),
      manualSortOrder: z.boolean().optional().default(true),
      status: z.enum(['active', 'trashed']),
      revision: z.number().int().positive(),
      contentSchemaVersion: z.number().int().positive(),
      tags: z.array(z.string()),
      path: z.string().min(1),
      warnings: z.array(z.object({ code: z.string(), path: z.string(), message: z.string() })).optional(),
    }),
  ),
  assets: z.array(
    z.object({
      id: z.uuid(),
      originalFilename: z.string().min(1),
      path: z.string().min(1),
      size: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/i),
    }),
  ),
  warnings: z.array(z.unknown()).optional(),
});

function readU16(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 2 > bytes.byteLength) throw new ImportArchiveInvalidError('ZIP 元数据不完整。');
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 2).getUint16(0, true);
}

function readU32(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.byteLength) throw new ImportArchiveInvalidError('ZIP 元数据不完整。');
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, true);
}

function decodeZipName(bytes: Uint8Array, utf8: boolean): string {
  try {
    return utf8 ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : strFromU8(bytes, true);
  } catch {
    throw new ImportArchiveInvalidError('ZIP 包含无效文件名。');
  }
}

function safeArchivePath(raw: string): string {
  const path = raw.normalize('NFC');
  const segments = path.split('/');
  if (
    !path ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.startsWith('/') ||
    /^[A-Za-z]:/.test(path) ||
    segments.some(segment => segment === '.' || segment === '..')
  ) {
    throw new ImportArchiveInvalidError(`ZIP 包含不安全路径：${raw || '（空路径）'}。`);
  }
  return path;
}

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, value) => {
    let result = value;
    for (let bit = 0; bit < 8; bit += 1) result = (result >>> 1) ^ (result & 1 ? 0xedb88320 : 0);
    return result >>> 0;
  });
  let result = 0xffffffff;
  for (const byte of bytes) result = crcTable[(result ^ byte) & 0xff]! ^ (result >>> 8);
  return (result ^ 0xffffffff) >>> 0;
}

function extractZip(archive: Uint8Array): ZipEntry[] {
  const minimumEocd = Math.max(0, archive.byteLength - 65_557);
  let eocd = -1;
  for (let offset = archive.byteLength - 22; offset >= minimumEocd; offset -= 1) {
    if (readU32(archive, offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new ImportArchiveInvalidError('ZIP 缺少有效的中央目录结尾。');
  const disk = readU16(archive, eocd + 4);
  const centralDisk = readU16(archive, eocd + 6);
  const entriesOnDisk = readU16(archive, eocd + 8);
  const entryCount = readU16(archive, eocd + 10);
  const centralSize = readU32(archive, eocd + 12);
  const centralOffset = readU32(archive, eocd + 16);
  const commentLength = readU16(archive, eocd + 20);
  if (
    eocd + 22 + commentLength !== archive.byteLength ||
    disk !== 0 ||
    centralDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff ||
    centralOffset + centralSize !== eocd
  ) {
    throw new ImportArchiveInvalidError('ZIP 目录布局损坏或暂不支持。');
  }
  if (entryCount > MAX_IMPORT_ARCHIVE_ENTRIES) {
    throw new ImportLimitExceededError(`ZIP 条目超过 ${MAX_IMPORT_ARCHIVE_ENTRIES} 个上限。`);
  }

  const metadata: Array<{
    path: string;
    directory: boolean;
    compression: number;
    compressedSize: number;
    originalSize: number;
    crc: number;
    dataOffset: number;
  }> = [];
  const names = new Set<string>();
  let offset = centralOffset;
  let inflatedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (readU32(archive, offset) !== 0x02014b50) throw new ImportArchiveInvalidError('ZIP 中央目录已损坏。');
    const flags = readU16(archive, offset + 8);
    const compression = readU16(archive, offset + 10);
    const crc = readU32(archive, offset + 16);
    const compressedSize = readU32(archive, offset + 20);
    const originalSize = readU32(archive, offset + 24);
    const nameLength = readU16(archive, offset + 28);
    const extraLength = readU16(archive, offset + 30);
    const fileCommentLength = readU16(archive, offset + 32);
    const localOffset = readU32(archive, offset + 42);
    const end = offset + 46 + nameLength + extraLength + fileCommentLength;
    if (
      end > eocd ||
      flags & 1 ||
      (compression !== 0 && compression !== 8) ||
      compressedSize === 0xffffffff ||
      originalSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      throw new ImportArchiveInvalidError('ZIP 条目使用了不支持或损坏的元数据。');
    }
    const rawPath = decodeZipName(archive.subarray(offset + 46, offset + 46 + nameLength), Boolean(flags & 0x0800));
    const path = safeArchivePath(rawPath);
    if (names.has(path)) throw new ImportArchiveInvalidError(`ZIP 包含重复路径：${path}。`);
    names.add(path);
    if (readU32(archive, localOffset) !== 0x04034b50)
      throw new ImportArchiveInvalidError(`ZIP 条目缺少本地头：${path}。`);
    const localFlags = readU16(archive, localOffset + 6);
    const localCompression = readU16(archive, localOffset + 8);
    const localNameLength = readU16(archive, localOffset + 26);
    const localExtraLength = readU16(archive, localOffset + 28);
    const localName = decodeZipName(
      archive.subarray(localOffset + 30, localOffset + 30 + localNameLength),
      Boolean(localFlags & 0x0800),
    );
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    if (
      localFlags !== flags ||
      localCompression !== compression ||
      localName !== rawPath ||
      dataOffset + compressedSize > centralOffset
    ) {
      throw new ImportArchiveInvalidError(`ZIP 条目的本地元数据不一致：${path}。`);
    }
    const directory = path.endsWith('/');
    if (!directory) {
      if (originalSize > MAX_IMPORT_INFLATED_BYTES - inflatedBytes) {
        throw new ImportLimitExceededError(`ZIP 解压后超过 ${MAX_IMPORT_INFLATED_BYTES} 字节上限。`);
      }
      inflatedBytes += originalSize;
    }
    metadata.push({ path, directory, compression, compressedSize, originalSize, crc, dataOffset });
    offset = end;
  }
  if (offset !== eocd) throw new ImportArchiveInvalidError('ZIP 中央目录大小与条目不一致。');

  return metadata.flatMap(entry => {
    if (entry.directory) return [];
    const compressed = archive.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
    let bytes: Uint8Array;
    try {
      if (entry.compression === 0) {
        if (entry.compressedSize !== entry.originalSize) throw new Error('stored size mismatch');
        bytes = compressed.slice();
      } else {
        bytes = Uint8Array.from(inflateRawSync(compressed, { maxOutputLength: Math.max(1, entry.originalSize) }));
      }
    } catch {
      throw new ImportArchiveInvalidError(`ZIP 条目无法解压：${entry.path}。`);
    }
    if (bytes.byteLength !== entry.originalSize || crc32(bytes) !== entry.crc) {
      throw new ImportArchiveInvalidError(`ZIP 条目的大小或校验和不匹配：${entry.path}。`);
    }
    return [{ path: entry.path, bytes }];
  });
}

function decodeMarkdown(path: string, bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_IMPORT_MARKDOWN_BYTES) {
    throw new ImportLimitExceededError(`Markdown 文件超过 ${MAX_IMPORT_MARKDOWN_BYTES} 字节上限：${path}。`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .trimEnd();
  } catch {
    throw new ImportArchiveInvalidError(`Markdown 文件不是有效 UTF-8：${path}。`);
  }
}

function markdownTitle(path: string, markdown: string): { title: string; markdown: string } {
  const firstLineEnd = markdown.indexOf('\n');
  const firstLine = firstLineEnd < 0 ? markdown : markdown.slice(0, firstLineEnd);
  if (/^#[ \t]+/.test(firstLine)) {
    const parsed = fromMarkdown(firstLine).content.content?.[0];
    if (parsed?.type === 'heading' && parsed.attrs?.level === 1) {
      const title = extractPlainText({ type: 'doc', content: [parsed] }).trim();
      if (title) {
        const rest = firstLineEnd < 0 ? '' : markdown.slice(firstLineEnd + 1).replace(/^\n/, '');
        return { title, markdown: rest };
      }
    }
  }
  const basename = posix.basename(path).replace(/\.md$/i, '').trim();
  return { title: basename || 'Untitled', markdown };
}

function escapeExportTitle(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\\/g, '\\\\')
    .replace(/([\[\]*_`])/g, '\\$1')
    .trim();
}

function stripExportTitle(markdown: string, title: string): { markdown: string; stripped: boolean } {
  const heading = `# ${escapeExportTitle(title)}`;
  if (markdown === heading) return { markdown: '', stripped: true };
  if (!markdown.startsWith(`${heading}\n`)) return { markdown, stripped: false };
  return { markdown: markdown.slice(heading.length + 1).replace(/^\n/, ''), stripped: true };
}

function mimeTypeFor(filename: string, bytes: Uint8Array): string {
  const extension = posix.extname(filename).toLowerCase();
  const byExtension = (
    {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.pdf': 'application/pdf',
      '.txt': 'text/plain',
      '.html': 'text/html',
      '.htm': 'text/html',
      '.md': 'text/markdown',
      '.csv': 'text/csv',
      '.json': 'application/json',
      '.zip': 'application/zip',
    } as Record<string, string>
  )[extension];
  if (byExtension) return byExtension;
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x47, 0x49, 0x46, 0x38, 0x37, 0x61) || starts(0x47, 0x49, 0x46, 0x38, 0x39, 0x61)) return 'image/gif';
  if (
    starts(0x52, 0x49, 0x46, 0x46) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return 'image/webp';
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf';
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06) || starts(0x50, 0x4b, 0x07, 0x08))
    return 'application/zip';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'text/plain';
  } catch {
    return 'application/octet-stream';
  }
}

function parseManifest(entries: readonly ZipEntry[], manifestBytes: Uint8Array): ParsedWorkspaceImport {
  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes));
  } catch {
    throw new ImportArchiveInvalidError('manifest.json 不是有效的 UTF-8 JSON。');
  }
  const result = manifestSchema.safeParse(rawManifest);
  if (!result.success) throw new ImportArchiveInvalidError('manifest.json 不是受支持的 DontsKb 导出格式 v1。');
  const manifest = result.data;
  if (manifest.documents.length === 0) throw new ImportArchiveInvalidError('manifest.json 不包含可导入页面。');
  if (manifest.documents.length > MAX_IMPORT_DOCUMENTS)
    throw new ImportLimitExceededError(`导入页面超过 ${MAX_IMPORT_DOCUMENTS} 个上限。`);
  if (manifest.assets.length > MAX_IMPORT_ASSETS)
    throw new ImportLimitExceededError(`导入附件超过 ${MAX_IMPORT_ASSETS} 个上限。`);
  const byPath = new Map(entries.map(entry => [entry.path, entry]));
  const allowedPaths = new Set(['manifest.json', 'README.md']);
  const documentById = new Map(manifest.documents.map(document => [document.id, document]));
  if (documentById.size !== manifest.documents.length)
    throw new ImportArchiveInvalidError('manifest.json 包含重复页面 ID。');
  const assetIds = new Set<string>();
  const sourcePaths = new Set<string>();
  for (const item of [...manifest.documents, ...manifest.assets]) {
    item.path = safeArchivePath(item.path);
    if (sourcePaths.has(item.path)) throw new ImportArchiveInvalidError(`manifest.json 包含重复路径：${item.path}。`);
    sourcePaths.add(item.path);
    allowedPaths.add(item.path);
    if (!byPath.has(item.path)) throw new ImportArchiveInvalidError(`manifest.json 引用了缺失资源：${item.path}。`);
  }
  for (const asset of manifest.assets) {
    if (assetIds.has(asset.id)) throw new ImportArchiveInvalidError('manifest.json 包含重复附件 ID。');
    assetIds.add(asset.id);
  }
  const unexpected = entries.find(entry => !allowedPaths.has(entry.path));
  if (unexpected) throw new ImportArchiveInvalidError(`ZIP 包含 manifest.json 未声明的资源：${unexpected.path}。`);

  const pathById = new Map<string, string>();
  const visiting = new Set<string>();
  const displayPath = (id: string): string => {
    const cached = pathById.get(id);
    if (cached) return cached;
    const document = documentById.get(id);
    if (!document) throw new ImportArchiveInvalidError(`manifest.json 引用了缺失父页面：${id}。`);
    if (visiting.has(id)) throw new ImportArchiveInvalidError('manifest.json 页面层级存在循环。');
    visiting.add(id);
    const parentPath = document.parentId === null ? null : displayPath(document.parentId);
    const path = parentPath === null ? document.title : `${parentPath}/${document.title}`;
    visiting.delete(id);
    pathById.set(id, path);
    return path;
  };
  for (const document of manifest.documents) displayPath(document.id);

  const warnings: ImportWarning[] = [];
  const documents = manifest.documents.map(document => {
    const source = decodeMarkdown(document.path, byPath.get(document.path)!.bytes);
    const stripped = stripExportTitle(source, document.title);
    const displayPath = pathById.get(document.id)!;
    if (!stripped.stripped)
      warnings.push({ path: document.path, message: '未识别到导出生成的标题行，原始首行已保留在正文中。' });
    if (document.status === 'trashed') warnings.push({ path: document.path, message: '回收站页面将作为新页面导入。' });
    for (const warning of document.warnings ?? []) {
      warnings.push({
        path: document.path,
        message: `导出转换告警：${warning.message} (${warning.code} at ${warning.path})`,
      });
    }
    return {
      sourceId: document.id,
      sourceKey: document.id,
      parentSourceKey: document.parentId,
      sourcePath: document.path,
      path: document.path,
      parentPath: document.parentId === null ? null : documentById.get(document.parentId)!.path,
      displayPath,
      title: document.title,
      tags: document.tags,
      markdown: stripped.markdown,
      sortOrder: document.sortOrder,
      manualSortOrder: document.manualSortOrder,
    } satisfies ParsedImportDocument;
  });
  const assets = manifest.assets.map(asset => {
    const bytes = byPath.get(asset.path)!.bytes;
    if (
      bytes.byteLength !== asset.size ||
      createHash('sha256').update(bytes).digest('hex') !== asset.sha256.toLowerCase()
    ) {
      throw new ImportArchiveInvalidError(`附件与 manifest.json 中的大小或 SHA-256 不一致：${asset.path}。`);
    }
    const input = { filename: asset.originalFilename, mimeType: mimeTypeFor(asset.originalFilename, bytes), bytes };
    const validated = validateAssetUpload(input);
    return {
      sourceId: asset.id,
      sourcePath: asset.path,
      filename: validated.filename,
      mimeType: validated.mimeType,
      bytes,
    } satisfies ParsedImportAsset;
  });
  return { documents, assets, warnings };
}

function parseGeneric(entries: readonly ZipEntry[]): ParsedWorkspaceImport {
  const markdownEntries = entries.filter(entry => /\.md$/i.test(entry.path));
  if (markdownEntries.length === 0) throw new ImportArchiveInvalidError('导入内容至少需要一个 Markdown 文件。');
  const directoryPaths = new Set<string>();
  for (const entry of markdownEntries) {
    const directory = posix.dirname(entry.path);
    if (directory === '.') continue;
    let current = '';
    for (const segment of directory.split('/')) {
      current = current ? `${current}/${segment}` : segment;
      directoryPaths.add(current);
    }
  }
  if (markdownEntries.length + directoryPaths.size > MAX_IMPORT_DOCUMENTS) {
    throw new ImportLimitExceededError(`导入页面（含目录页）超过 ${MAX_IMPORT_DOCUMENTS} 个上限。`);
  }
  const assetEntries = entries.filter(entry => !/\.md$/i.test(entry.path));
  if (assetEntries.length > MAX_IMPORT_ASSETS)
    throw new ImportLimitExceededError(`导入附件超过 ${MAX_IMPORT_ASSETS} 个上限。`);
  const assets = assetEntries.map(entry => {
    const input = {
      filename: posix.basename(entry.path),
      mimeType: mimeTypeFor(entry.path, entry.bytes),
      bytes: entry.bytes,
    };
    const validated = validateAssetUpload(input);
    return {
      sourcePath: entry.path,
      filename: validated.filename,
      mimeType: validated.mimeType,
      bytes: entry.bytes,
    } satisfies ParsedImportAsset;
  });
  const documents: ParsedImportDocument[] = [];
  directoryPaths.clear();
  for (const entry of markdownEntries) {
    const directory = posix.dirname(entry.path);
    if (directory !== '.') {
      let current = '';
      for (const segment of directory.split('/')) {
        current = current ? `${current}/${segment}` : segment;
        if (!directoryPaths.has(current)) {
          directoryPaths.add(current);
          const slash = current.lastIndexOf('/');
          documents.push({
            sourceKey: `${current}/`,
            parentSourceKey: slash < 0 ? null : `${current.slice(0, slash)}/`,
            sourcePath: `${current}/`,
            path: `${current}/`,
            parentPath: slash < 0 ? null : `${current.slice(0, slash)}/`,
            displayPath: current,
            title: segment,
            tags: [],
            markdown: '',
          });
        }
      }
    }
    const source = decodeMarkdown(entry.path, entry.bytes);
    const titled = markdownTitle(entry.path, source);
    const parentPath = directory === '.' ? null : directory;
    documents.push({
      sourceKey: entry.path,
      parentSourceKey: parentPath === null ? null : `${parentPath}/`,
      sourcePath: entry.path,
      path: entry.path,
      parentPath: parentPath === null ? null : `${parentPath}/`,
      displayPath: parentPath === null ? titled.title : `${parentPath}/${titled.title}`,
      title: titled.title,
      tags: [],
      markdown: titled.markdown,
    });
  }
  return { documents, assets, warnings: [] };
}

export function parseWorkspaceImport(files: readonly ImportSourceFile[]): ParsedWorkspaceImport {
  if (files.length === 0) throw new ImportArchiveInvalidError('请在 multipart 的 files 字段中选择文件。');
  if (files.length > MAX_IMPORT_DOCUMENTS)
    throw new ImportLimitExceededError(`上传文件超过 ${MAX_IMPORT_DOCUMENTS} 个上限。`);
  let inputBytes = 0;
  for (const file of files) {
    if (file.bytes.byteLength > MAX_IMPORT_INPUT_BYTES - inputBytes) {
      throw new ImportLimitExceededError(`导入输入总计超过 ${MAX_IMPORT_INPUT_BYTES} 字节上限。`);
    }
    inputBytes += file.bytes.byteLength;
  }
  const zipFiles = files.filter(file => /\.zip$/i.test(file.filename) || file.mimeType === 'application/zip');
  if (zipFiles.length > 0) {
    if (files.length !== 1 || zipFiles.length !== 1)
      throw new ImportArchiveInvalidError('请选择多份 Markdown 文件，或只选择一份 ZIP 文件。');
    const extracted = extractZip(zipFiles[0]!.bytes);
    const ignored = extracted.filter(
      entry => entry.path.startsWith('__MACOSX/') || posix.basename(entry.path) === '.DS_Store',
    );
    const entries = extracted.filter(entry => !ignored.includes(entry));
    const manifest = entries.find(entry => entry.path === 'manifest.json');
    const parsed = manifest ? parseManifest(entries, manifest.bytes) : parseGeneric(entries);
    return {
      ...parsed,
      warnings: [
        ...ignored.map(entry => ({ path: entry.path, message: '已忽略 macOS 归档元数据。' })),
        ...parsed.warnings,
      ],
    };
  }
  if (files.some(file => !/\.md$/i.test(file.filename)))
    throw new ImportArchiveInvalidError('直接导入只接受 .md 文件。');
  const entries = files.map(file => ({ path: safeArchivePath(file.filename), bytes: file.bytes }));
  if (new Set(entries.map(entry => entry.path)).size !== entries.length)
    throw new ImportArchiveInvalidError('直接导入包含重复文件路径。');
  return parseGeneric(entries);
}
