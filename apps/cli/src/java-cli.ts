import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createJavaClient,
  type JavaSchemas,
  type JavaSessionRecord,
  type JavaSessionStore,
  SdkError,
} from '@dontskb/sdk/java';
import { openBrowser } from './browser.js';
import { normalizeBaseUrl } from './config.js';
import { ensureOutputDir, readJsonFile, writeAtomic, writeJsonAtomic } from './files.js';
import { readTextInput } from './input.js';
import { editSchema, loadPrepared, makePrepared, prepareMedia, validatePlan, verifyBinding } from './java-content.js';
import { uploadJavaAsset } from './java-upload.js';
import { isValidProfileName } from './paths.js';
import { SESSION_LOCK_OPTIONS, withFileLock } from './session-store.js';

export const CLI_VERSION = '0.4.0-java';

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
export function javaPaths(configDir: string | undefined, profile: string) {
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
function fileStore(file: string): JavaSessionStore {
  return {
    read: () => readJsonFile<JavaSessionRecord>(file),
    write: value => writeJsonAtomic(file, value),
    clear: () => writeAtomic(file, ''),
    withExclusiveLock: action => withFileLock(file, SESSION_LOCK_OPTIONS, action),
  };
}
const HELP = `DontsKb Java CLI (独立 java-v1 配置与凭据)
全局: --config-dir <dir> --profile <name> --server <HTTP(S) origin> --format json|text
命令:
 auth login [--name <name>] [--no-browser] | status | logout
 config use <profile> --server <origin> | list
 docs read <id> [--view text|markdown|outline --block-id <id> --limit <256..64000> --cursor <cursor>]
 blocks get <id> --block-id <id>
 changes prepare <id> --file <plan-or-operations.json> [--base-revision <n> --title <title> --out <prepared.json>]
 changes preview|commit --file <prepared.json>
 media prepare <id> --block-id <id> [--asset-id <id> | --source-asset-id <id> --preview-asset-id <id>] --out <prepared.json>
 schema edits
 docs list | tree | get <id> | save <id> --base-revision <n> --file <content.json> [--title <title>]
 docs create --title <title> [--markdown-file <file> | --file <content.json>] [--parent-id <id>] [--position <n>] [--operation-id <uuid>]
 docs move <id> [--parent-id <id|null>] --position <n>
 docs trash|restore <id> --base-revision <n>
 docs versions <id> [--limit <n> --cursor <cursor>] | version <id> <revision> | restore-version <id> <revision> --base-revision <n>
 docs checkpoint <id> --base-revision <n> [--summary <text>]
 docs attachments <id> | attach|detach <id> --asset-id <id>
 docs backlinks|outbound-links|tags <id> | set-tags <id> --tag-id <id> (repeat)
 docs export <id> --out <file.md> | preview-markdown --file <file.md>
 search <query> [--scope documents|captures|all --tag <name> --root <id> --cursor <cursor> --limit <n>]
 tags list|create|rename|delete [<id>] [--name <name>]
 captures create [--url <url> | --text-file <file>] [--title <title> --note <note> --asset-id <id> --operation-id <uuid>]
 captures list [--query <q> --kind <kind> --source <source> --organization-state <state> --trashed --page <n> --page-size <n>]
 captures get <id> | update <id> --base-revision <n> [--title <text|null> --note <text|null>]
 captures trash|restore|archive|unarchive <id> --base-revision <n>
 captures link <id> --base-revision <n> [--document-id <id> (repeat)]
 assets upload <file> [--mime-type <mime> --resume-asset-id <id>] | download <id> --out <file> | get <id>
 navigation get | favorite <id> --favorite true|false | visit <id>
 settings get | patch --theme system|light|dark --document-font sans|serif --document-width standard|wide
 captures document-preview --file <request.json> [--out <preview.json>]
 captures create-document <previewId> --digest <digest> | batch --file <request.json>
 exchange preview --file <workspace.zip|note.md> [--out <preview.json>]
 exchange confirm --file <same-file> --digest <digest> --operation-id <uuid> | operation <operationId>
 exchange export --document-id <id> (repeat) [--include-descendants] --out <workspace.zip>
 Agent运行时不在本CLI范围。局部编辑只通过公开edits协议，原生v4整篇正文使用docs get/save与CAS。
`;
const commandOptions: Record<string, string[]> = {
  'auth.login': ['name', 'no-browser'],
  'auth.status': [],
  'auth.logout': [],
  'config.use': [],
  'config.list': [],
  'docs.list': [],
  'docs.tree': [],
  'docs.get': [],
  'docs.read': ['view', 'block-id', 'limit', 'cursor'],
  'blocks.get': ['block-id'],
  'changes.prepare': ['file', 'base-revision', 'title', 'operation-id', 'out'],
  'changes.preview': ['file'],
  'changes.commit': ['file'],
  'media.prepare': ['block-id', 'asset-id', 'source-asset-id', 'preview-asset-id', 'out'],
  'schema.edits': [],
  'docs.save': ['base-revision', 'file', 'title'],
  'docs.create': ['title', 'markdown-file', 'file', 'parent-id', 'position', 'operation-id'],
  'docs.move': ['parent-id', 'position'],
  'docs.trash': ['base-revision'],
  'docs.restore': ['base-revision'],
  'docs.versions': ['limit', 'cursor'],
  'docs.version': [],
  'docs.checkpoint': ['base-revision', 'summary'],
  'docs.attachments': [],
  'docs.attach': ['asset-id'],
  'docs.detach': ['asset-id'],
  'docs.restore-version': ['base-revision'],
  'docs.backlinks': [],
  'docs.outbound-links': [],
  'docs.tags': [],
  'docs.set-tags': ['tag-id'],
  'docs.export': ['out'],
  'docs.preview-markdown': ['file'],
  'tags.list': [],
  'tags.create': ['name'],
  'tags.rename': ['name'],
  'tags.delete': [],
  'captures.create': ['url', 'text-file', 'title', 'note', 'asset-id', 'operation-id'],
  'captures.list': ['query', 'kind', 'source', 'organization-state', 'trashed', 'page', 'page-size'],
  'captures.get': [],
  'captures.update': ['base-revision', 'title', 'note'],
  'captures.trash': ['base-revision'],
  'captures.restore': ['base-revision'],
  'captures.archive': ['base-revision'],
  'captures.unarchive': ['base-revision'],
  'captures.link': ['base-revision', 'document-id'],
  'assets.upload': ['mime-type', 'resume-asset-id'],
  'assets.download': ['out'],
  'assets.get': [],
  'search': ['scope', 'tag', 'root', 'cursor', 'limit'],
  'captures.document-preview': ['file', 'out'],
  'captures.create-document': ['digest'],
  'captures.batch': ['file'],
  'exchange.preview': ['file', 'out'],
  'exchange.confirm': ['file', 'digest', 'operation-id'],
  'exchange.operation': [],
  'exchange.export': ['document-id', 'include-descendants', 'out'],
  'navigation.get': [],
  'navigation.favorite': ['favorite'],
  'navigation.visit': [],
  'settings.get': [],
  'settings.patch': ['theme', 'document-font', 'document-width'],
};
const globalOptions = ['config-dir', 'profile', 'server', 'format', 'timeout', 'help', 'version'];
const multiple = ['asset-id', 'tag-id', 'document-id'];
const booleans = ['trashed', 'help', 'version', 'no-browser', 'include-descendants'];
const allOptions = Object.fromEntries(
  [...new Set([...globalOptions, ...Object.values(commandOptions).flat()])].map(key => [
    key,
    {
      type: booleans.includes(key) ? ('boolean' as const) : ('string' as const),
      ...(multiple.includes(key) ? { multiple: true } : {}),
    },
  ]),
);

export async function main(argv: string[], deps: Dependencies = {}): Promise<number> {
  let uploadRecovery: { assetId: string; nextAction: string } | undefined;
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
    const parsed = parseArgs({ args: argv, options: allOptions, allowPositionals: true, strict: true });
    const values = parsed.values;
    const text = (key: string) => (typeof values[key] === 'string' ? (values[key] as string) : undefined);
    const required = (key: string) => {
      const value = text(key);
      if (value === undefined || value === '') throw new Error(`缺少 --${key}。`);
      return value;
    };
    const integer = (key: string, fallback?: number, min = 1) => {
      const source = text(key);
      if (source === undefined && fallback !== undefined) return fallback;
      if (!source || !/^\d+$/.test(source) || !Number.isSafeInteger(Number(source)) || Number(source) < min)
        throw new Error(`--${key}需要整数且>=${min}。`);
      return Number(source);
    };
    const nullable = (key: string) => (text(key) === 'null' ? null : text(key));
    const ids = (key: string): string[] => (values[key] as string[] | undefined) ?? [];
    if (values.version) {
      stdout(`${CLI_VERSION}\n`);
      return 0;
    }
    if (values.help || parsed.positionals.length === 0) {
      stdout(HELP);
      return 0;
    }
    if (text('format') && !['json', 'text'].includes(required('format'))) throw new Error('--format需json或text。');
    const [group, action, ...rest] = parsed.positionals;
    const key = group === 'search' ? 'search' : `${group}.${action}`;
    const allowed = commandOptions[key];
    if (!allowed) throw new Error('该命令暂未迁移到Java接口，请运行 --help 查看已实现命令。');
    for (const option of Object.keys(values))
      if (!globalOptions.includes(option) && !allowed.includes(option)) throw new Error(`该命令不接受 --${option}。`);
    const args = group === 'search' ? [action, ...rest].filter((value): value is string => !!value) : rest;
    const expected =
      key === 'search'
        ? 1
        : ['docs.version', 'docs.restore-version'].includes(key)
          ? 2
          : [
                'docs.get',
                'blocks.get',
                'changes.prepare',
                'media.prepare',
                'docs.read',
                'docs.save',
                'docs.move',
                'docs.trash',
                'docs.restore',
                'docs.versions',
                'docs.checkpoint',
                'docs.attachments',
                'docs.attach',
                'docs.detach',
                'docs.backlinks',
                'docs.outbound-links',
                'docs.tags',
                'docs.set-tags',
                'docs.export',
                'tags.rename',
                'tags.delete',
                'captures.get',
                'captures.update',
                'captures.trash',
                'captures.restore',
                'captures.archive',
                'captures.unarchive',
                'captures.link',
                'assets.upload',
                'assets.download',
                'assets.get',
                'navigation.favorite',
                'navigation.visit',
                'config.use',
                'captures.create-document',
                'exchange.operation',
              ].includes(key)
            ? 1
            : 0;
    if (args.length !== expected) throw new Error(`该命令需要${expected}个位置参数。`);
    const id = args[0]!;
    const defaultPaths = javaPaths(text('config-dir'), 'default');
    const saved = await readJsonFile<Config>(defaultPaths.config);
    const config: Config =
      saved?.protocol === 'java-opaque-v1'
        ? saved
        : { protocol: 'java-opaque-v1', currentProfile: 'default', profiles: {} };
    const profile = text('profile') ?? config.currentProfile;
    const paths = javaPaths(text('config-dir'), profile);
    const result = (data: unknown) => {
      stdout(`${JSON.stringify({ schemaVersion: 1, protocol: 'java-opaque-v1', ok: true, data }, null, 2)}\n`);
      return 0;
    };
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
    if (!origin) throw new Error('请先使用 config use <profile> --server <origin> 配置Java服务。');
    const client = createJavaClient({
      baseUrl: origin,
      sessionStore: persistence,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
      timeoutMs: integer('timeout', 30) * 1000,
    });
    const revision = () => ({ baseRevision: integer('base-revision') });
    const input = async <T>(file: string): Promise<T> => JSON.parse(await readTextInput(file, 'file')) as T;
    switch (key) {
      case 'auth.status':
        return result({
          state: (await client.auth.storedIdentity()) ? 'active' : 'logged_out',
          user: await client.auth.storedIdentity(),
          server: origin,
        });
      case 'auth.logout':
        await client.auth.logout();
        return result(null);
      case 'auth.login': {
        const grant = await client.auth.device.start(text('name') ?? 'DontsKb Java CLI');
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
          const selected = ids('asset-id');
          if (selected.length > 1) throw new Error('只能提供一个 --asset-id。');
          plan = await prepareMedia(client, id, required('block-id'), {
            ...(selected[0] ? { assetId: selected[0] } : {}),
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
        if (text('file') && text('markdown-file')) throw new Error('--file与--markdown-file不能同时提供。');
        const content = text('file')
          ? await input<JavaSchemas['DocumentContent']>(required('file'))
          : (
              await client.documents.previewMarkdown(
                text('markdown-file') ? await readTextInput(required('markdown-file'), 'markdown-file') : '',
              )
            ).content;
        return result(
          await client.documents.create({
            title: text('title') ?? '',
            content,
            operationId: text('operation-id') ?? crypto.randomUUID(),
            ...(text('parent-id') ? { parentId: nullable('parent-id')! } : {}),
            ...(text('position') ? { position: integer('position', undefined, 0) } : {}),
          }),
        );
      }
      case 'docs.save':
        return result(
          await client.documents.save(id, {
            ...revision(),
            ...(text('title') === undefined ? {} : { title: text('title')! }),
            content: await input<JavaSchemas['DocumentContent']>(required('file')),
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
        const selected = ids('asset-id');
        if (selected.length !== 1) throw new Error('需要且只能提供一个--asset-id。');
        return result(
          key === 'docs.attach'
            ? await client.documents.attach(id, selected[0]!)
            : await client.documents.detach(id, selected[0]!),
        );
      }
      case 'docs.backlinks':
        return result(await client.documents.backlinks(id));
      case 'docs.outbound-links':
        return result(await client.documents.outboundLinks(id));
      case 'docs.tags':
        return result(await client.call(api => api.GET('/api/v1/documents/{id}/tags', { params: { path: { id } } })));
      case 'docs.set-tags':
        return result(
          await client.call(api =>
            api.PUT('/api/v1/documents/{id}/tags', { params: { path: { id } }, body: { tagIds: ids('tag-id') } }),
          ),
        );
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
      case 'search':
        return result(
          await client.search({
            q: id,
            ...(text('scope') ? { scope: required('scope') as 'documents' | 'captures' | 'all' } : {}),
            ...(text('tag') ? { tag: required('tag') } : {}),
            ...(text('root') ? { root: required('root') } : {}),
            ...(text('cursor') ? { cursor: required('cursor') } : {}),
            limit: integer('limit', 20),
          }),
        );
      case 'captures.create':
        return result(
          await client.captures.create({
            clientOperationId: text('operation-id') ?? crypto.randomUUID(),
            source: 'cli',
            rawText: text('text-file') ? await readTextInput(required('text-file'), 'text-file') : '',
            ...(text('url') ? { sourceUrl: required('url') } : {}),
            ...(text('title') ? { userTitle: required('title') } : {}),
            ...(text('note') ? { note: required('note') } : {}),
            assetIds: ids('asset-id'),
          }),
        );
      case 'captures.list':
        return result(
          await client.captures.list({
            page: integer('page', 1),
            pageSize: integer('page-size', 20),
            trashed: values.trashed === true,
            ...(text('query') ? { q: required('query') } : {}),
            ...(text('kind') ? { kind: required('kind') as JavaSchemas['Capture']['kind'] } : {}),
            ...(text('source') ? { source: required('source') as JavaSchemas['Capture']['source'] } : {}),
            ...(text('organization-state')
              ? { organizationState: required('organization-state') as JavaSchemas['Capture']['organizationState'] }
              : {}),
          }),
        );
      case 'captures.document-preview': {
        const preview = await client.captures.previewDocument(
          await input<JavaSchemas['CapturePreviewRequest']>(required('file')),
        );
        if (text('out'))
          await writeFile(required('out'), JSON.stringify(preview, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
        return result(preview);
      }
      case 'captures.create-document':
        return result(await client.captures.confirmDocument(id, required('digest')));
      case 'captures.batch':
        return result(await client.captures.batch(await input<JavaSchemas['CaptureBatchRequest']>(required('file'))));
      case 'exchange.preview':
      case 'exchange.confirm': {
        const file = required('file');
        const files = [
          {
            filename: file.split(/[\\/]/).pop()!,
            mimeType: file.endsWith('.zip') ? 'application/zip' : 'text/markdown',
            bytes: new Uint8Array(await readFile(file)),
          },
        ];
        const data =
          key === 'exchange.preview'
            ? await client.exchange.preview(files)
            : await client.exchange.confirm(files, required('digest'), required('operation-id'));
        if (text('out'))
          await writeFile(required('out'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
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
      case 'captures.update':
        return result(
          await client.captures.update(id, {
            ...revision(),
            ...(text('title') !== undefined ? { userTitle: nullable('title')! } : {}),
            ...(text('note') !== undefined ? { note: nullable('note')! } : {}),
          }),
        );
      case 'captures.trash':
        return result(await client.captures.trash(id, revision()));
      case 'captures.restore':
        return result(await client.captures.restore(id, revision()));
      case 'captures.archive':
        return result(await client.captures.archive(id, revision()));
      case 'captures.unarchive':
        return result(await client.captures.unarchive(id, revision()));
      case 'captures.link':
        return result(await client.captures.replaceLinks(id, { ...revision(), documentIds: ids('document-id') }));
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
          await uploadJavaAsset(client, inspected, {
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
      case 'settings.patch':
        return result(
          await client.call(api =>
            api.PATCH('/api/v1/settings/preferences', {
              body: {
                ...(text('theme') ? { theme: required('theme') as JavaSchemas['Preferences']['theme'] } : {}),
                ...(text('document-font')
                  ? { documentFont: required('document-font') as JavaSchemas['Preferences']['documentFont'] }
                  : {}),
                ...(text('document-width')
                  ? { documentWidth: required('document-width') as JavaSchemas['Preferences']['documentWidth'] }
                  : {}),
              },
            }),
          ),
        );
      default:
        throw new Error('该命令暂未迁移。');
    }
  } catch (error) {
    const unknown = error instanceof SdkError && error.kind === 'unknown_outcome';
    const localIo =
      error instanceof Error && 'code' in error && typeof error.code === 'string' && /^E[A-Z]+$/.test(error.code);
    const code = unknown
      ? 'outcome_unknown'
      : error instanceof SdkError
        ? (error.code ?? error.kind)
        : localIo
          ? 'local_io'
          : 'usage';
    const status = error instanceof SdkError ? error.status : undefined;
    stderr(
      `${JSON.stringify({ schemaVersion: 1, protocol: 'java-opaque-v1', ok: false, error: { code, ...(unknown ? { outcome: 'unknown', retryable: true, nextAction: uploadRecovery?.nextAction ?? '保留原prepared文件，使用changes commit --file <同一原文件>重试；不要修改计划或更换operationId。' } : {}), ...(uploadRecovery ? uploadRecovery : {}), message: error instanceof SdkError ? error.message : error instanceof Error && !('code' in error) ? error.message : '本地操作失败。' } })}\n`,
    );
    return unknown
      ? 7
      : localIo
        ? 1
        : error instanceof SdkError
          ? status === 401 || error.kind === 'session_required'
            ? 3
            : status === 403
              ? 4
              : status === 404
                ? 5
                : status === 409
                  ? 6
                  : error.kind === 'abort'
                    ? 130
                    : 8
          : 2;
  }
}
