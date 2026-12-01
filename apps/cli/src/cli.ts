import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { type ApiSchemas, createClient, SdkError, type SessionRecord, type SessionStore } from '@dontskb/sdk';
import { uploadAsset } from './asset-upload.js';
import { openBrowser } from './browser.js';
import { parseCliArguments } from './cli-arguments.js';
import { normalizeBaseUrl } from './config.js';
import { editSchema, loadPrepared, makePrepared, prepareMedia, validatePlan, verifyBinding } from './content.js';
import { CliError, EXIT_CODES } from './errors.js';
import { ensureOutputDir, readJsonFile, writeAtomic, writeJsonAtomic } from './files.js';
import { readTextInput } from './input.js';
import { isValidProfileName } from './paths.js';
import { LockBusy, SESSION_LOCK_OPTIONS, withFileLock } from './session-store.js';
import { bundledSkills, installSkills } from './skills.js';
import { updateCli } from './update.js';

export const CLI_VERSION = '0.6.0';

interface Config {
  protocol: 'java-opaque-v1';
  currentProfile: string;
  profiles: Record<string, { baseUrl: string }>;
}
interface Dependencies {
  fetch?: typeof globalThis.fetch;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}
export function profilePaths(configDir: string | undefined, profile: string) {
  if (!isValidProfileName(profile)) throw new Error('无效profile名称。');
  const root = join(
    configDir ?? join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config'), 'dontskb'),
    'java-v1',
  );
  return {
    config: join(root, 'config.json'),
    session: join(root, 'profiles', profile, 'session.json'),
    uploads: join(root, 'profiles', profile, 'pending-uploads'),
  };
}
function fileStore(file: string): SessionStore {
  return {
    read: () => readJsonFile<SessionRecord>(file),
    write: value => writeJsonAtomic(file, value),
    clear: () => writeAtomic(file, ''),
    withExclusiveLock: action => withFileLock(file, SESSION_LOCK_OPTIONS, action),
  };
}
interface CommandRecovery {
  operationId: string;
  nextAction: string;
  replayable: boolean;
}

export async function main(argv: string[], deps: Dependencies = {}): Promise<number> {
  let uploadRecovery: { assetId: string; nextAction: string } | undefined;
  let recovery: CommandRecovery | undefined;
  const stdout =
    deps.stdout ??
    (text => {
      process.stdout.write(text);
    });
  const stderr =
    deps.stderr ??
    (text => {
      process.stderr.write(text);
    });
  try {
    const parsed = parseCliArguments(argv, CLI_VERSION);
    if (parsed.kind === 'output') {
      stdout(parsed.output);
      return 0;
    }
    const { key, args, values, text, required, optionalText, optionalTrimmed, integer, nullable, ids } = parsed;
    const id = args[0]!;
    const result = (data: unknown) => {
      stdout(`${JSON.stringify({ schemaVersion: 1, protocol: 'java-opaque-v1', ok: true, data }, null, 2)}\n`);
      return 0;
    };
    if (key === 'update') {
      const interactive = process.stdout.isTTY && process.stderr.isTTY && !process.env.CI && !text('format');
      const checkOnly = values.check === true;
      if (interactive) stderr(checkOnly ? '正在检查 CLI 稳定版…\n' : '正在检查版本，有新版时将下载并校验安装包…\n');
      const update = await updateCli(CLI_VERSION, checkOnly, deps.fetch);
      if (interactive) {
        const message =
          update.status === 'updated'
            ? `已升级到 DontsKb CLI ${update.currentVersion}。`
            : update.status === 'available' && 'nextAction' in update
              ? `发现新版 ${update.latestVersion}。${update.nextAction}`
              : update.status === 'ahead'
                ? `当前版本 ${update.currentVersion} 高于已发布的稳定版。`
                : `已是最新稳定版 ${update.currentVersion}。`;
        stderr(message + '\n');
      }
      return result(update);
    }
    if (key === 'skills.install') return result(await installSkills(optionalTrimmed('agent'), optionalTrimmed('dir')));
    if (key === 'skills.list' || key === 'skills.show') {
      const skills = await bundledSkills();
      if (key === 'skills.list')
        return result(skills.map(({ name, description, path }) => ({ name, description, path })));
      const skill = skills.find(item => item.name === id);
      if (!skill)
        throw new CliError('not_found', '未知 Skill。', { nextAction: '用 dontskb skills list 查看随包目录。' });
      return result({ name: skill.name, content: skill.content });
    }
    const defaultPaths = profilePaths(text('config-dir'), 'default');
    const saved = await readJsonFile<Config>(defaultPaths.config);
    const config: Config =
      saved?.protocol === 'java-opaque-v1'
        ? saved
        : { protocol: 'java-opaque-v1', currentProfile: 'default', profiles: {} };
    const profile = text('profile') ?? config.currentProfile;
    const paths = profilePaths(text('config-dir'), profile);
    if (key === 'schema.edits') return result(editSchema());
    if (key === 'config.use') {
      if (!isValidProfileName(id)) throw new Error('无效profile名称。');
      const origin = normalizeBaseUrl(required('server'));
      await withFileLock(paths.config, SESSION_LOCK_OPTIONS, async () => {
        const latest = (await readJsonFile<Config>(paths.config)) ?? config;
        latest.currentProfile = id;
        latest.profiles[id] = { baseUrl: origin };
        await writeJsonAtomic(paths.config, latest);
      });
      return result({ profile: id, server: origin });
    }
    if (key === 'config.list') return result(config);
    const configuredOrigin = text('server') ?? config.profiles[profile]?.baseUrl;
    const origin = configuredOrigin ? normalizeBaseUrl(configuredOrigin) : undefined;
    const persistence = fileStore(paths.session);
    if (key === 'auth.status' && !origin) return result({ state: 'logged_out', protocol: 'java-opaque-v1' });
    if (!origin) throw new Error('请先使用 config use <profile> --server <origin> 配置服务地址。');
    const client = createClient({
      baseUrl: origin,
      sessionStore: persistence,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
      timeoutMs: integer('timeout', 30) * 1000,
    });
    const revision = () => ({ baseRevision: integer('base-revision') });
    const input = async <T>(file: string): Promise<T> => JSON.parse(await readTextInput(file, 'file')) as T;
    switch (key) {
      case 'auth.status': {
        const user = await client.auth.storedIdentity();
        return result({
          state: user ? 'active' : 'logged_out',
          user,
          server: origin,
        });
      }
      case 'auth.logout':
        await client.auth.logout();
        return result(null);
      case 'auth.login': {
        const grant = await client.auth.device.start(text('name') ?? 'DontsKb CLI');
        stderr(`请在浏览器确认设备请求：${grant.verificationUriComplete}\n确认码：${grant.userCode}（10分钟内有效）\n`);
        if (!values['no-browser']) await openBrowser(grant.verificationUriComplete);
        const signal = new AbortController();
        const cancel = () => signal.abort();
        process.once('SIGINT', cancel);
        try {
          const user = await client.auth.device.awaitApproval(grant, { signal: signal.signal });
          await withFileLock(paths.config, SESSION_LOCK_OPTIONS, async () => {
            const latest = (await readJsonFile<Config>(paths.config)) ?? config;
            latest.profiles[profile] = { baseUrl: normalizeBaseUrl(origin) };
            latest.currentProfile = profile;
            await writeJsonAtomic(paths.config, latest);
          });
          return result({ user, server: origin });
        } finally {
          process.off('SIGINT', cancel);
        }
      }
      case 'docs.list':
        return result(await client.documents.list());
      case 'docs.tree':
        return result(await client.documents.tree());
      case 'docs.get':
        return result(await client.documents.get(id));
      case 'docs.read': {
        const view = text('view');
        if (view !== undefined && !['text', 'markdown', 'outline'].includes(view))
          throw new Error('--view需要text、markdown或outline。');
        const limit = integer('limit', 12000, 256);
        if (limit > 64000) throw new Error('--limit最多64000。');
        return result(
          await client.content.read(id, {
            ...(view !== undefined ? { view: view as 'text' | 'markdown' | 'outline' } : {}),
            ...(text('limit') !== undefined ? { limit } : {}),
            ...(text('block-id') ? { blockId: required('block-id') } : {}),
            ...(text('cursor') ? { cursor: required('cursor') } : {}),
          }),
        );
      }
      case 'blocks.get':
        return result(await client.content.block(id, required('block-id')));
      case 'changes.prepare':
      case 'media.prepare': {
        let plan;
        if (key === 'media.prepare') {
          required('out');
          const assetId = optionalTrimmed('asset-id');
          plan = await prepareMedia(client, id, required('block-id'), {
            ...(assetId ? { assetId } : {}),
            ...(text('source-asset-id') ? { sourceAssetId: required('source-asset-id') } : {}),
            ...(text('preview-asset-id') ? { previewAssetId: required('preview-asset-id') } : {}),
          });
        } else {
          const raw = await input<unknown>(required('file'));
          if (Array.isArray(raw)) {
            plan = validatePlan({
              operationId: text('operation-id') ?? crypto.randomUUID(),
              ...revision(),
              ...(text('title') !== undefined ? { title: text('title') } : {}),
              operations: raw,
            });
          } else {
            plan = validatePlan(raw);
            if (text('base-revision') !== undefined && revision().baseRevision !== plan.baseRevision)
              throw new Error('--base-revision与计划不一致。');
            if (text('operation-id') !== undefined && required('operation-id') !== plan.operationId)
              throw new Error('--operation-id与计划不一致。');
            if (text('title') !== undefined && required('title') !== plan.title)
              throw new Error('--title与计划不一致。');
          }
        }
        const user = await client.auth.me();
        const preview = await client.edits.preview(id, structuredClone(plan));
        const prepared = makePrepared(origin, user.id, id, plan, preview);
        if (text('out')) {
          const file = required('out');
          await writeJsonAtomic(file, prepared);
          return result({
            documentId: id,
            baseRevision: plan.baseRevision,
            operationId: plan.operationId,
            digest: prepared.digest,
            preview: prepared.preview,
            file,
          });
        }
        return result(prepared);
      }
      case 'changes.preview':
      case 'changes.commit': {
        const prepared = loadPrepared(await input<unknown>(required('file')));
        await verifyBinding(client, origin, prepared);
        if (key === 'changes.preview') {
          const preview = await client.edits.preview(prepared.documentId, structuredClone(prepared.plan));
          if (preview.digest !== prepared.digest || preview.resultHash !== prepared.preview.resultHash)
            throw new Error('预览已变化；请重新读取并 prepare，不能自动重基。');
          return result(preview);
        }
        recovery = {
          operationId: prepared.plan.operationId,
          replayable: true,
          nextAction:
            '保留原 prepared 文件，使用 changes commit --file <同一原文件> 重试，不要修改计划或更换 operationId。',
        };
        const cancellation = new AbortController();
        const cancel = () => cancellation.abort();
        process.once('SIGINT', cancel);
        try {
          return result(
            await client.edits.commit(
              prepared.documentId,
              { plan: structuredClone(prepared.plan), digest: prepared.digest },
              { signal: cancellation.signal },
            ),
          );
        } finally {
          process.removeListener('SIGINT', cancel);
        }
      }
      case 'docs.create': {
        if (text('file') !== undefined && text('markdown-file') !== undefined)
          throw new Error('--file与--markdown-file不能同时提供。');
        const content =
          text('file') !== undefined
            ? await input<ApiSchemas['DocumentContent']>(required('file'))
            : (
                await client.documents.previewMarkdown(
                  text('markdown-file') !== undefined
                    ? await readTextInput(required('markdown-file'), 'markdown-file')
                    : '',
                )
              ).content;
        const operationId = optionalText('operation-id') ?? crypto.randomUUID();
        const frozenContent = text('file') !== undefined;
        recovery = {
          operationId,
          replayable: frozenContent,
          nextAction: frozenContent
            ? `保留同一份原生正文和参数，使用 --operation-id ${operationId} 重试 docs create。`
            : '按标题和目标父级查找并读取新文章，核对内容。重新转换 Markdown 会分配新的块 ID，结果未明时请保留原操作号。',
        };
        return result(
          await client.documents.create({
            title: text('title') ?? '',
            content,
            operationId,
            ...(text('parent-id') !== undefined ? { parentId: nullable('parent-id')! } : {}),
            ...(text('position') !== undefined ? { position: integer('position', undefined, 0) } : {}),
          }),
        );
      }
      case 'docs.save':
        return result(
          await client.documents.save(id, {
            ...revision(),
            ...(text('title') === undefined ? {} : { title: text('title')! }),
            content: await input<ApiSchemas['DocumentContent']>(required('file')),
          }),
        );
      case 'docs.move':
        return result(
          await client.documents.move(id, {
            parentId: nullable('parent-id') ?? null,
            position: integer('position', undefined, 0),
          }),
        );
      case 'docs.trash':
        return result(await client.documents.trash(id, revision()));
      case 'docs.restore':
        return result(await client.documents.restore(id, revision()));
      case 'docs.versions':
        return result(await client.documents.versions(id, integer('limit', 50), text('cursor')));
      case 'docs.version':
      case 'docs.restore-version': {
        const version = args[1]!;
        if (!/^\d+$/.test(version) || !Number.isSafeInteger(Number(version)) || Number(version) < 1)
          throw new Error('版本需为正整数。');
        return result(
          key === 'docs.version'
            ? await client.documents.version(id, Number(version))
            : await client.documents.restoreVersion(id, Number(version), revision().baseRevision),
        );
      }
      case 'docs.checkpoint':
        return result(
          await client.documents.checkpoint(id, {
            ...revision(),
            ...(text('summary') !== undefined ? { summary: required('summary') } : {}),
          }),
        );
      case 'docs.attachments':
        return result(await client.documents.attachments(id));
      case 'docs.attach':
      case 'docs.detach': {
        const assetId = required('asset-id');
        return result(
          key === 'docs.attach'
            ? await client.documents.attach(id, assetId)
            : await client.documents.detach(id, assetId),
        );
      }
      case 'docs.backlinks':
        return result(await client.documents.backlinks(id));
      case 'docs.outbound-links':
        return result(await client.documents.outboundLinks(id));
      case 'docs.tags':
        return result(await client.call(api => api.GET('/api/v1/documents/{id}/tags', { params: { path: { id } } })));
      case 'docs.set-tags': {
        const tags = ids('tag-id');
        if (tags.length > 0 === (values.clear === true) || tags.some(tag => !tag.trim())) {
          throw new Error('提供一个或多个 --tag-id，或用 --clear 明确清空全部标签。');
        }
        return result(
          await client.call(api =>
            api.PUT('/api/v1/documents/{id}/tags', { params: { path: { id } }, body: { tagIds: tags } }),
          ),
        );
      }
      case 'docs.preview-markdown':
        return result(await client.documents.previewMarkdown(await readTextInput(required('file'), 'file')));
      case 'docs.export': {
        const data = await client.documents.markdown(id);
        const file = required('out');
        await ensureOutputDir(dirname(file));
        await writeFile(file, data.markdown, { mode: 0o600, flag: 'wx' });
        return result({ ...data, markdown: undefined, file });
      }
      case 'tags.list':
        return result(await client.call(api => api.GET('/api/v1/tags')));
      case 'tags.create':
        return result(await client.call(api => api.POST('/api/v1/tags', { body: { name: required('name') } })));
      case 'tags.rename':
        return result(
          await client.call(api =>
            api.PUT('/api/v1/tags/{id}', { params: { path: { id } }, body: { name: required('name') } }),
          ),
        );
      case 'tags.delete':
        return result(await client.call(api => api.DELETE('/api/v1/tags/{id}', { params: { path: { id } } })));
      case 'search': {
        if (!id.trim()) throw new Error('缺少搜索关键词。');
        const scope = optionalText('scope');
        if (scope !== undefined && !['documents', 'captures', 'all'].includes(scope))
          throw new Error('--scope需documents、captures或all。');
        const searchTag = optionalTrimmed('tag');
        const rootDocumentId = optionalTrimmed('root');
        const cursor = optionalText('cursor');
        return result(
          await client.search({
            q: id,
            ...(scope !== undefined ? { scope: scope as 'documents' | 'captures' | 'all' } : {}),
            ...(searchTag !== undefined ? { tag: searchTag } : {}),
            ...(rootDocumentId !== undefined ? { rootDocumentId } : {}),
            ...(cursor !== undefined ? { cursor } : {}),
            limit: integer('limit', 20),
          }),
        );
      }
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
        recovery = {
          operationId,
          replayable: true,
          nextAction: `保留原输入内容与附件 ID，使用同一 --operation-id ${operationId} 重试 captures create。`,
        };
        return result(
          await client.captures.create({
            clientOperationId: operationId,
            ...(rawText !== undefined ? { rawText } : {}),
            ...(sourceUrl !== undefined ? { sourceUrl } : {}),
            ...(titleValue ? { title: titleValue } : {}),
            ...(entryValue ? { entry: entryValue } : {}),
            ...(tags.length > 0 ? { tags } : {}),
            ...(assetIds.length > 0 ? { assetIds } : {}),
          }),
        );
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
        return result(
          await client.captures.list({
            ...(view !== undefined ? { view: view as 'all' | 'pinned' | 'archived' | 'trashed' | 'random' } : {}),
            ...(kind !== undefined ? { kind: kind as ApiSchemas['CaptureCard']['kind'] } : {}),
            ...(listTag !== undefined ? { tag: listTag } : {}),
            ...(q !== undefined ? { q } : {}),
            ...(cursor !== undefined ? { cursor } : {}),
            ...(limit !== undefined ? { limit } : {}),
          }),
        );
      }
      case 'exchange.preview':
      case 'exchange.confirm': {
        const file = required('file');
        const out = text('out') !== undefined ? required('out') : undefined;
        const files = [
          {
            filename: file.split(/[\\/]/).pop()!,
            mimeType: file.endsWith('.zip') ? 'application/zip' : 'text/markdown',
            bytes: new Uint8Array(await readFile(file)),
          },
        ];
        let data;
        if (key === 'exchange.preview') {
          data = await client.exchange.preview(files);
        } else {
          const digest = required('digest');
          const operationId = required('operation-id');
          recovery = {
            operationId,
            replayable: true,
            nextAction: `用 exchange operation ${operationId} 查询状态。重试 exchange confirm 时保留原文件、--digest ${digest} 和 --operation-id ${operationId}。`,
          };
          data = await client.exchange.confirm(files, digest, operationId);
        }
        if (out !== undefined) {
          await ensureOutputDir(dirname(out));
          await writeFile(out, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
        }
        return result(data);
      }
      case 'exchange.operation':
        return result(await client.exchange.operation(id));
      case 'exchange.export': {
        const file = required('out');
        const bytes = await client.exchange.export({
          documentIds: ids('document-id'),
          includeDescendants: values['include-descendants'] === true,
        });
        await ensureOutputDir(dirname(file));
        await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
        return result({ file, size: bytes.length });
      }
      case 'captures.get':
        return result(await client.captures.get(id));
      case 'captures.patch': {
        const clearTitle = values['clear-title'] === true;
        if (clearTitle && text('title') !== undefined) throw new Error('--title与--clear-title不能同时提供。');
        const pinnedArg = text('pinned');
        if (pinnedArg !== undefined && !['true', 'false'].includes(pinnedArg))
          throw new Error('--pinned需true或false。');
        const archivedArg = text('archived');
        if (archivedArg !== undefined && !['true', 'false'].includes(archivedArg))
          throw new Error('--archived需true或false。');
        if (text('title') === undefined && !clearTitle && pinnedArg === undefined && archivedArg === undefined)
          throw new Error('请至少提供 --title、--clear-title、--pinned 或 --archived。');
        return result(
          await client.captures.patch(id, {
            ...(text('title') !== undefined ? { title: required('title') } : {}),
            ...(clearTitle ? { clearTitle: true } : {}),
            ...(pinnedArg !== undefined ? { pinned: pinnedArg === 'true' } : {}),
            ...(archivedArg !== undefined ? { archived: archivedArg === 'true' } : {}),
            ...(text('base-revision') !== undefined ? revision() : {}),
          }),
        );
      }
      case 'captures.tag.add':
      case 'captures.tag.remove': {
        const tagName = args[1]!;
        if (!tagName.trim()) throw new Error('标签名不能为空。');
        return result(
          key === 'captures.tag.add'
            ? await client.captures.addTag(id, tagName)
            : await client.captures.removeTag(id, tagName),
        );
      }
      case 'captures.entry.add':
      case 'captures.entry.update': {
        if (text('body') !== undefined && text('body-file') !== undefined)
          throw new Error('--body与--body-file不能同时提供。');
        if (text('body') === undefined && text('body-file') === undefined)
          throw new Error('缺少 --body 或 --body-file。');
        const entryBody = text('body-file')
          ? await readTextInput(required('body-file'), 'body-file')
          : required('body');
        if (!entryBody.trim()) throw new Error('追记正文不能为空。');
        return result(
          key === 'captures.entry.add'
            ? await client.captures.addEntry(id, entryBody)
            : await client.captures.updateEntry(id, args[1]!, entryBody),
        );
      }
      case 'captures.entry.delete':
        return result(await client.captures.deleteEntry(id, args[1]!));
      case 'captures.trash':
        return result(await client.captures.trash(id));
      case 'captures.restore':
        return result(await client.captures.restore(id));
      case 'captures.delete':
        return result(await client.captures.deletePermanently(id));
      case 'captures.refresh-snapshot':
        return result(await client.captures.refreshSnapshot(id));
      case 'captures.re-enrich':
        return result(await client.captures.reEnrich(id));
      case 'captures.promote': {
        const position = text('position') !== undefined ? integer('position', undefined, 0) : undefined;
        if (position !== undefined && position > 10000) throw new Error('--position最多10000。');
        const operationId = optionalText('operation-id') ?? crypto.randomUUID();
        recovery = {
          operationId,
          replayable: false,
          nextAction: `用 docs tree 或 search 定位目标文章，再用 docs read 对照卡片 ${id} 的来源和内容。不能唯一核实时请报告结果未知，保留此操作号。`,
        };
        const body: ApiSchemas['CapturePromoteRequest'] = {
          clientOperationId: operationId,
          ...(text('title') !== undefined ? { title: required('title') } : {}),
          ...(text('parent-id') !== undefined ? { parentId: required('parent-id') } : {}),
          ...(position !== undefined ? { position } : {}),
        };
        return result(await client.captures.promoteToDocument(id, body));
      }
      case 'captures.tags':
        return result(await client.captures.listTags());
      case 'captures.stats':
        return result(await client.captures.stats());
      case 'assets.get':
        return result(await client.assets.metadata(id));
      case 'assets.upload': {
        const knownTypes: Record<string, string> = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.avif': 'image/avif',
          '.pdf': 'application/pdf',
          '.txt': 'text/plain',
          '.drawio': 'text/plain',
          '.html': 'text/html',
          '.htm': 'text/html',
          '.md': 'text/markdown',
          '.json': 'application/json',
          '.zip': 'application/zip',
        };
        const inspected = {
          filename: id.split(/[\\/]/).pop()!,
          mimeType: text('mime-type') ?? knownTypes[extname(id).toLowerCase()] ?? 'application/octet-stream',
          bytes: new Uint8Array(await readFile(id)),
        };
        return result(
          await uploadAsset(client, inspected, {
            origin,
            path: id,
            directory: paths.uploads,
            ...(text('resume-asset-id') ? { resumeAssetId: required('resume-asset-id') } : {}),
            onCheckpoint: assetId => {
              const command = [
                'dontskb',
                '--config-dir',
                resolve(dirname(dirname(paths.config))),
                '--profile',
                profile,
                '--server',
                origin,
                'assets',
                'upload',
                resolve(id),
                '--mime-type',
                inspected.mimeType,
                '--resume-asset-id',
                assetId,
              ]
                .map(value => `'${value.replaceAll("'", "'\\''")}'`)
                .join(' ');
              uploadRecovery = { assetId, nextAction: `保留本机文件，用同一账号恢复附件：${command}` };
            },
          }),
        );
      }
      case 'assets.download': {
        const file = required('out');
        const bytes = await client.assets.download(id);
        await ensureOutputDir(dirname(file));
        await writeFile(file, bytes, { mode: 0o600, flag: 'wx' });
        return result({ id, file, size: bytes.length });
      }
      case 'navigation.get':
        return result(await client.call(api => api.GET('/api/v1/navigation')));
      case 'navigation.favorite': {
        const favorite = required('favorite');
        if (!['true', 'false'].includes(favorite)) throw new Error('--favorite需true或false。');
        return result(
          await client.call(api =>
            api.PUT('/api/v1/documents/{id}/favorite', {
              params: { path: { id } },
              body: { favorite: favorite === 'true' },
            }),
          ),
        );
      }
      case 'navigation.visit':
        return result(await client.call(api => api.POST('/api/v1/documents/{id}/visit', { params: { path: { id } } })));
      case 'settings.get':
        return result(await client.call(api => api.GET('/api/v1/settings/preferences')));
      case 'settings.patch': {
        const theme = parsed.preference('theme');
        const documentFont = parsed.preference('document-font');
        const documentWidth = parsed.preference('document-width');
        const body = {
          ...(theme && { theme }),
          ...(documentFont && { documentFont }),
          ...(documentWidth && { documentWidth }),
        };
        if (!Object.keys(body).length)
          throw new CliError('usage', '至少指定 --theme、--document-font 或 --document-width。');
        return result(await client.call(api => api.PATCH('/api/v1/settings/preferences', { body })));
      }
      default:
        throw new Error('该命令暂未迁移。');
    }
  } catch (error) {
    const failure = resolveCliFailure(error, uploadRecovery, recovery);
    stderr(`${JSON.stringify({ schemaVersion: 1, protocol: 'java-opaque-v1', ok: false, error: failure.payload })}\n`);
    return failure.exitCode;
  }
}

export function resolveCliFailure(
  error: unknown,
  uploadRecovery?: { assetId: string; nextAction: string },
  recovery?: CommandRecovery,
): { exitCode: number; payload: Record<string, unknown> } {
  if (error instanceof CliError) {
    return {
      exitCode: error.exitCode,
      payload: {
        code: error.code,
        ...(error.retryable ? { retryable: true } : {}),
        ...(error.nextAction ? { nextAction: error.nextAction } : {}),
        ...(error.extra ?? {}),
        message: error.message,
      },
    };
  }
  if (error instanceof LockBusy) {
    return {
      exitCode: EXIT_CODES.busy,
      payload: { code: 'busy', message: error.message },
    };
  }
  if (error instanceof SdkError) {
    const unknown = error.kind === 'unknown_outcome';
    const status = error.status;
    const nextAction =
      uploadRecovery?.nextAction ??
      recovery?.nextAction ??
      error.recovery?.nextAction ??
      '请求已发送，结果未知。先查询目标的当前状态，核实原操作是否生效。';
    const exitCode = unknown
      ? 7
      : status === 401 || error.kind === 'session_required'
        ? 3
        : status === 403
          ? 4
          : status === 404
            ? 5
            : status === 400 || status === 422 || error.kind === 'invalid_input'
              ? 2
              : status === 409 || error.kind === 'revision_conflict' || error.kind === 'idempotency_conflict'
                ? 6
                : error.kind === 'abort'
                  ? 130
                  : 8;
    return {
      exitCode,
      payload: {
        code: unknown ? 'outcome_unknown' : (error.code ?? error.kind),
        ...(unknown
          ? {
              outcome: 'unknown',
              retryable: (error.recovery?.retryable ?? false) && !!(uploadRecovery || recovery?.replayable),
              nextAction,
              ...(recovery ? { operationId: recovery.operationId } : {}),
            }
          : {}),
        ...(error.kind === 'revision_conflict' ? { nextAction: '读取目标的当前修订，核对变更后重新准备操作。' } : {}),
        ...(error.kind === 'idempotency_conflict'
          ? { nextAction: '核对原操作号对应的输入。重试原操作时保持输入完全一致。' }
          : {}),
        ...(uploadRecovery ?? {}),
        message: unknown ? '提交结果未知。' : error.message,
      },
    };
  }
  const localIo =
    error instanceof Error && 'code' in error && typeof error.code === 'string' && /^E[A-Z]+$/.test(error.code);
  if (localIo) {
    return { exitCode: 1, payload: { code: 'local_io', message: '本地操作失败。' } };
  }
  const parseArgsError =
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('ERR_PARSE_ARGS');
  return {
    exitCode: 2,
    payload: {
      code: 'usage',
      message: error instanceof Error && (!('code' in error) || parseArgsError) ? error.message : '本地操作失败。',
    },
  };
}
