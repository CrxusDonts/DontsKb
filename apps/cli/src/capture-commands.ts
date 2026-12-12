import type { ApiSchemas, Client } from '@dontskb/sdk';
import type { parseCliArguments } from './cli-arguments.js';
import type { CommandRecovery } from './cli-failure.js';
import { CliError } from './errors.js';
import { readTextInput } from './input.js';

type Command = Extract<ReturnType<typeof parseCliArguments>, { kind: 'command' }>;

export async function runCaptureCommand(
  captures: Client['captures'],
  parsed: Command,
  remember: (recovery: CommandRecovery) => void,
): Promise<unknown> {
  const { key, args, values, text, required, optionalText, optionalTrimmed, integer, ids } = parsed;
  const id = args[0]!;
  switch (key) {
    case 'captures.create': {
      if (text('entry') !== undefined && text('entry-file') !== undefined)
        throw new Error('--entry与--entry-file不能同时提供。');
      const rawText =
        text('text-file') !== undefined ? await readTextInput(required('text-file'), 'text-file') : undefined;
      const sourceUrl = optionalTrimmed('url')?.trim();
      const titleValue = text('title')?.trim();
      const entryRaw =
        text('entry-file') !== undefined ? await readTextInput(required('entry-file'), 'entry-file') : text('entry');
      const entryValue = entryRaw?.trim();
      const tags = ids('tag');
      if (tags.some(tag => !tag.trim())) throw new Error('标签名不能为空。');
      const assetIds = ids('asset-id');
      if (!(rawText && rawText.trim()) && !sourceUrl && assetIds.length === 0)
        throw new Error('请至少提供 --text-file、--url 或 --asset-id。');
      const operationId = optionalText('operation-id') ?? crypto.randomUUID();
      remember({
        operationId,
        replayable: true,
        nextAction: `保留原输入内容与附件 ID，使用同一 --operation-id ${operationId} 重试 captures create。`,
      });
      return captures.create({
        clientOperationId: operationId,
        ...(rawText !== undefined ? { rawText } : {}),
        ...(sourceUrl !== undefined ? { sourceUrl } : {}),
        ...(titleValue ? { title: titleValue } : {}),
        ...(entryValue ? { entry: entryValue } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(assetIds.length > 0 ? { assetIds } : {}),
      });
    }
    case 'captures.list': {
      const view = text('view');
      if (view !== undefined && !['all', 'pinned', 'archived', 'trashed', 'random'].includes(view))
        throw new Error('--view需要all、pinned、archived、trashed或random。');
      const kind = text('kind');
      if (kind !== undefined && !['note', 'link', 'quote', 'image'].includes(kind))
        throw new Error('--kind需要note、link、quote或image。');
      const limit = text('limit') !== undefined ? integer('limit', undefined, 1) : undefined;
      if (limit !== undefined && limit > 50) throw new Error('--limit最多50。');
      const listTag = optionalTrimmed('tag');
      const q = optionalTrimmed('q');
      const cursor = optionalText('cursor');
      return captures.list({
        ...(view !== undefined ? { view: view as 'all' | 'pinned' | 'archived' | 'trashed' | 'random' } : {}),
        ...(kind !== undefined ? { kind: kind as ApiSchemas['CaptureCard']['kind'] } : {}),
        ...(listTag !== undefined ? { tag: listTag } : {}),
        ...(q !== undefined ? { q } : {}),
        ...(cursor !== undefined ? { cursor } : {}),
        ...(limit !== undefined ? { limit } : {}),
      });
    }
    case 'captures.get':
      return captures.get(id);
    case 'captures.patch': {
      const clearTitle = values['clear-title'] === true;
      if (clearTitle && text('title') !== undefined) throw new Error('--title与--clear-title不能同时提供。');
      const pinnedArg = text('pinned');
      if (pinnedArg !== undefined && !['true', 'false'].includes(pinnedArg)) throw new Error('--pinned需true或false。');
      const archivedArg = text('archived');
      if (archivedArg !== undefined && !['true', 'false'].includes(archivedArg))
        throw new Error('--archived需true或false。');
      if (text('title') === undefined && !clearTitle && pinnedArg === undefined && archivedArg === undefined)
        throw new Error('请至少提供 --title、--clear-title、--pinned 或 --archived。');
      return captures.patch(id, {
        ...(text('title') !== undefined ? { title: required('title') } : {}),
        ...(clearTitle ? { clearTitle: true } : {}),
        ...(pinnedArg !== undefined ? { pinned: pinnedArg === 'true' } : {}),
        ...(archivedArg !== undefined ? { archived: archivedArg === 'true' } : {}),
        ...(text('base-revision') !== undefined ? { baseRevision: integer('base-revision') } : {}),
      });
    }
    case 'captures.tag.add':
    case 'captures.tag.remove': {
      const tagName = args[1]!;
      if (!tagName.trim()) throw new Error('标签名不能为空。');
      return key === 'captures.tag.add' ? await captures.addTag(id, tagName) : await captures.removeTag(id, tagName);
    }
    case 'captures.entry.add':
    case 'captures.entry.update': {
      if (text('body') !== undefined && text('body-file') !== undefined)
        throw new Error('--body与--body-file不能同时提供。');
      if (text('body') === undefined && text('body-file') === undefined)
        throw new Error('缺少 --body 或 --body-file。');
      const entryBody = text('body-file') ? await readTextInput(required('body-file'), 'body-file') : required('body');
      if (!entryBody.trim()) throw new Error('追记正文不能为空。');
      return key === 'captures.entry.add'
        ? await captures.addEntry(id, entryBody)
        : await captures.updateEntry(id, args[1]!, entryBody);
    }
    case 'captures.entry.delete':
      return captures.deleteEntry(id, args[1]!);
    case 'captures.trash':
      return captures.trash(id);
    case 'captures.restore':
      return captures.restore(id);
    case 'captures.delete':
      return captures.deletePermanently(id);
    case 'captures.refresh-snapshot':
      return captures.refreshSnapshot(id);
    case 'captures.re-enrich':
      return captures.reEnrich(id);
    case 'captures.promote': {
      const position = text('position') !== undefined ? integer('position', undefined, 0) : undefined;
      if (position !== undefined && position > 10000) throw new Error('--position最多10000。');
      const operationId = optionalText('operation-id') ?? crypto.randomUUID();
      remember({
        operationId,
        replayable: true,
        nextAction: `保持原卡片、标题、父页面和位置参数不变，使用 --operation-id ${operationId} 重试 captures promote。若出现操作冲突，用 docs read 核对目标文章，勿更换操作号。`,
      });
      const body: ApiSchemas['CapturePromoteRequest'] = {
        clientOperationId: operationId,
        ...(text('title') !== undefined ? { title: required('title') } : {}),
        ...(text('parent-id') !== undefined ? { parentId: required('parent-id') } : {}),
        ...(position !== undefined ? { position } : {}),
      };
      return captures.promoteToDocument(id, body);
    }
    case 'captures.tags':
      return captures.listTags();
    case 'captures.stats':
      return captures.stats();
    default:
      throw new CliError('internal', `未知收集命令 ${key}`);
  }
}
