import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type ApiSchemas, createClient, SdkError, type SessionRecord, type SessionStore } from '@dontskb/sdk';
import { uploadAsset } from './asset-upload.js';
import { openBrowser } from './browser.js';
import { normalizeBaseUrl } from './config.js';
import { editSchema, loadPrepared, makePrepared, prepareMedia, validatePlan, verifyBinding } from './content.js';
import { CliError, EXIT_CODES } from './errors.js';
import { ensureOutputDir, readJsonFile, writeAtomic, writeJsonAtomic } from './files.js';
import { readTextInput } from './input.js';
import { isValidProfileName } from './paths.js';
import { LockBusy, SESSION_LOCK_OPTIONS, withFileLock } from './session-store.js';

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
const HELP = `DontsKb CLI (独立 java-v1 配置与凭据)
全局: --config-dir <dir> --profile <name> --server <HTTP(S) origin> --format json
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
 captures create [--url <url>] [--text-file <file>] [--title <title>] [--entry <text> | --entry-file <file>] [--tag <name> (repeat)] [--asset-id <id> (repeat)] [--operation-id <uuid>]
 captures list [--view all|pinned|archived|trashed|random --kind note|link|quote|image --tag <name> --q <text> --cursor <cursor> --limit <1..50>]
 captures get <id> | patch <id> [--title <text> | --clear-title --pinned true|false --archived true|false --base-revision <n>]
 captures pin|unpin|archive|unarchive <id> [--base-revision <n>]
 captures tag add|remove <id> [--name <tag> | <tag>]
 captures entry add <id> (--body <text> | --body-file <file>)
 captures entry update <id> <entryId> (--body <text> | --body-file <file>) | entry delete <id> <entryId>
 captures trash|restore|delete|refresh-snapshot|re-enrich <id>
 captures promote <id> [--title <title> --parent-id <id> --position <n> --operation-id <uuid>]
 captures tags | stats
 assets upload <file> [--mime-type <mime> --resume-asset-id <id>] | download <id> --out <file> | get <id>
 navigation get | favorite <id> --favorite true|false | visit <id>
 settings get | patch --theme system|light|dark --document-font sans|serif --document-width standard|wide
 exchange preview --file <workspace.zip|note.md> [--out <preview.json>]
 exchange confirm --file <same-file> --digest <digest> --operation-id <uuid> | operation <operationId>
 exchange export --document-id <id> (repeat) [--include-descendants] --out <workspace.zip>
 Agent运行时不在本CLI范围。局部编辑只通过公开edits协议，原生v4整篇正文使用docs get/save与CAS。
`;
const CAPTURES_HELP = `DontsKb 收集引擎 v2 命令 (dontskb captures)

创建与查询:
  dontskb captures create [--url <url>] [--text-file <file>] [--title <title>]
                          [--entry <text> | --entry-file <file>]
                          [--tag <name> (repeat)] [--asset-id <id> (repeat)]
                          [--operation-id <uuid>]
      创建幂等收集卡片（支持纯文本、链接、同时提供 --url 与 --text-file 作为摘录，或图片附件；--text-file - / --entry-file - 读取标准输入）
  dontskb captures list [--view all|pinned|archived|trashed|random]
                        [--kind note|link|quote|image] [--tag <name>] [--q <text>]
                        [--cursor <cursor>] [--limit <1..50>]
      游标分页查询收集卡片或随机漫步（默认 view=all, limit=24）
  dontskb captures get <id>
      查看单张收集卡片完整详情（含网页主文 Markdown 快照、AI 理解与全部追记）
  dontskb captures tags
      列出当前账号未回收卡片的标签及计数
  dontskb captures stats
      统计各视图（total/pinned/archived/trashed）卡片数量

整理与状态:
  dontskb captures patch <id> [--title <text> | --clear-title]
                         [--pinned true|false] [--archived true|false] [--base-revision <n>]
      局部更新卡片标题、置顶或归档状态（base-revision 可选，提供时启用 CAS 冲突校验）
  dontskb captures pin|unpin|archive|unarchive <id> [--base-revision <n>]
      快捷置顶、取消置顶、归档或取消归档
  dontskb captures tag add <id> (--name <tag> | <tag>)
      添加单个用户标签（若原为 AI 标签则升级为 user）
  dontskb captures tag remove <id> (--name <tag> | <tag>)
      移除卡片上的指定标签（无论来源为 user 或 ai）

轻追记时间线:
  dontskb captures entry add <id> (--body <text> | --body-file <file>)
      追加一条轻追记（--body-file - 读取标准输入）
  dontskb captures entry update <id> <entryId> (--body <text> | --body-file <file>)
      编辑卡片上已有轻追记
  dontskb captures entry delete <id> <entryId>
      删除卡片上已有轻追记

生命周期与后台处理:
  dontskb captures trash <id>              移入回收站
  dontskb captures restore <id>            从回收站恢复
  dontskb captures delete <id>             永久删除回收站中的卡片
  dontskb captures refresh-snapshot <id>   重新排队抓取公开网页快照与封面图
  dontskb captures re-enrich <id>          重新排队执行 AI 理解（不改写用户标签）
  dontskb captures promote <id> [--title <title>] [--parent-id <id>] [--position <n>] [--operation-id <uuid>]
      一步将收集卡片转正为知识库正式 schemaVersion=4 页面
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
  'captures.create': ['url', 'text-file', 'title', 'entry', 'entry-file', 'tag', 'asset-id', 'operation-id'],
  'captures.list': ['view', 'kind', 'tag', 'q', 'cursor', 'limit'],
  'captures.get': [],
  'captures.patch': ['title', 'clear-title', 'pinned', 'archived', 'base-revision'],
  'captures.pin': ['base-revision'],
  'captures.unpin': ['base-revision'],
  'captures.archive': ['base-revision'],
  'captures.unarchive': ['base-revision'],
  'captures.tag.add': ['name'],
  'captures.tag.remove': ['name'],
  'captures.entry.add': ['body', 'body-file'],
  'captures.entry.update': ['body', 'body-file'],
  'captures.entry.delete': [],
  'captures.trash': [],
  'captures.restore': [],
  'captures.delete': [],
  'captures.refresh-snapshot': [],
  'captures.re-enrich': [],
  'captures.promote': ['title', 'parent-id', 'position', 'operation-id'],
  'captures.tags': [],
  'captures.stats': [],
  'assets.upload': ['mime-type', 'resume-asset-id'],
  'assets.download': ['out'],
  'assets.get': [],
  'search': ['scope', 'tag', 'root', 'cursor', 'limit'],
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
const multiple = ['asset-id', 'tag-id', 'document-id', 'tag'];
const booleans = ['clear-title', 'help', 'version', 'no-browser', 'include-descendants'];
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
  let unknownNextAction: string | undefined;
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
    const optionalText = (key: string) => (text(key) !== undefined ? required(key) : undefined);
    const optionalTrimmed = (key: string) => {
      const value = optionalText(key);
      if (value !== undefined && !value.trim()) throw new Error(`缺少 --${key}。`);
      return value;
    };
    const integer = (key: string, fallback?: number, min = 1) => {
      const source = text(key);
      if (source === undefined && fallback !== undefined) return fallback;
      if (!source || !/^\d+$/.test(source) || !Number.isSafeInteger(Number(source)) || Number(source) < min)
        throw new Error(`--${key}需要整数且>=${min}。`);
      return Number(source);
    };
    const nullable = (key: string) => {
      const value = optionalText(key);
      return value === 'null' ? null : value;
    };
    const ids = (key: string): string[] => (values[key] as string[] | undefined) ?? [];
    const single = (key: string): string | undefined => {
      const raw = values[key];
      if (raw === undefined) return undefined;
      if (typeof raw === 'string') return raw;
      if (Array.isArray(raw)) {
        if (raw.length > 1) throw new Error(`--${key}只能提供一个。`);
        if (raw[0] === '' || (typeof raw[0] === 'string' && !raw[0].trim())) throw new Error(`缺少 --${key}。`);
        return typeof raw[0] === 'string' ? raw[0] : undefined;
      }
      return undefined;
    };
    if (values.version) {
      stdout(`${CLI_VERSION}\n`);
      return 0;
    }
    if (
      values.help ||
      parsed.positionals.length === 0 ||
      (parsed.positionals.length === 1 && parsed.positionals[0] === 'captures')
    ) {
      stdout(parsed.positionals[0] === 'captures' ? CAPTURES_HELP : HELP);
      return 0;
    }
    if (text('format') !== undefined && required('format') !== 'json')
      throw new CliError('usage', '当前仅支持 --format json。');
    const [group, action, subAction, ...restAfterSub] = parsed.positionals;
    const isThreeWord = group === 'captures' && (action === 'entry' || action === 'tag') && Boolean(subAction);
    const key = group === 'search' ? 'search' : isThreeWord ? `${group}.${action}.${subAction}` : `${group}.${action}`;
    const allowed = commandOptions[key];
    if (!allowed) throw new Error('不支持该命令，请运行 --help 查看可用命令。');
    for (const option of Object.keys(values))
      if (!globalOptions.includes(option) && !allowed.includes(option)) throw new Error(`该命令不接受 --${option}。`);
    const args =
      group === 'search'
        ? [action, subAction, ...restAfterSub].filter((value): value is string => !!value)
        : isThreeWord
          ? restAfterSub
          : [subAction, ...restAfterSub].filter((value): value is string => !!value);
    const expected =
      key === 'search'
        ? 1
        : ['docs.version', 'docs.restore-version', 'captures.entry.update', 'captures.entry.delete'].includes(key)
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
                'captures.patch',
                'captures.pin',
                'captures.unpin',
                'captures.archive',
                'captures.unarchive',
                'captures.entry.add',
                'captures.trash',
                'captures.restore',
                'captures.delete',
                'captures.refresh-snapshot',
                'captures.re-enrich',
                'captures.promote',
                'assets.upload',
                'assets.download',
                'assets.get',
                'navigation.favorite',
                'navigation.visit',
                'config.use',
                'exchange.operation',
              ].includes(key)
            ? 1
            : 0;
    if (['captures.tag.add', 'captures.tag.remove'].includes(key)) {
      const validTagArgCount =
        (args.length === 1 && text('name') !== undefined) || (args.length === 2 && text('name') === undefined);
      if (!validTagArgCount) throw new Error('需要提供 <id> 与标签名（--name <tag> 或第二个位置参数）。');
    } else if (args.length !== expected) {
      throw new Error(`该命令需要${expected}个位置参数。`);
    }
    const id = args[0]!;
    const defaultPaths = profilePaths(text('config-dir'), 'default');
    const saved = await readJsonFile<Config>(defaultPaths.config);
    const config: Config =
      saved?.protocol === 'java-opaque-v1'
        ? saved
        : { protocol: 'java-opaque-v1', currentProfile: 'default', profiles: {} };
    const profile = text('profile') ?? config.currentProfile;
    const paths = profilePaths(text('config-dir'), profile);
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
        unknownNextAction =
          '保留原prepared文件，使用changes commit --file <同一原文件>重试；不要修改计划或更换operationId。';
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
        unknownNextAction = `保留原输入内容，使用同一 --operation-id ${operationId} 重试 docs create；不要更换 operationId。`;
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
      case 'search': {
        if (!id.trim()) throw new Error('缺少搜索关键词。');
        const scope = optionalText('scope');
        if (scope !== undefined && !['documents', 'captures', 'all'].includes(scope))
          throw new Error('--scope需documents、captures或all。');
        const searchTag = single('tag');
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
        unknownNextAction = `保留原输入内容与附件ID，使用同一 --operation-id ${operationId} 重试 captures create；不要更换 operationId。`;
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
        const listTag = single('tag');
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
          unknownNextAction = `保留原导入文件，使用同一 --digest ${digest} 与 --operation-id ${operationId} 重试 exchange confirm，或用 exchange operation ${operationId} 查询导入状态。`;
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
      case 'captures.pin':
      case 'captures.unpin':
        return result(
          await client.captures.patch(id, {
            pinned: key === 'captures.pin',
            ...(text('base-revision') !== undefined ? revision() : {}),
          }),
        );
      case 'captures.archive':
      case 'captures.unarchive':
        return result(
          await client.captures.patch(id, {
            archived: key === 'captures.archive',
            ...(text('base-revision') !== undefined ? revision() : {}),
          }),
        );
      case 'captures.tag.add':
      case 'captures.tag.remove': {
        const tagName = text('name') !== undefined ? required('name') : args[1]!;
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
        const operationId = optionalText('operation-id');
        unknownNextAction = operationId
          ? `使用同一 --operation-id ${operationId} 与相同参数重试 captures promote ${id}；不要更换 operationId，或先用 captures get ${id} 确认卡片是否已转正。`
          : `先用 captures get ${id} 或 docs tree 确认卡片是否已转正，再决定是否重新执行 captures promote ${id}（建议补充 --operation-id <uuid> 保持幂等）。`;
        const body: ApiSchemas['CapturePromoteRequest'] = {
          ...(operationId !== undefined ? { clientOperationId: operationId } : {}),
          ...(text('title') !== undefined ? { title: required('title') } : {}),
          ...(text('parent-id') !== undefined ? { parentId: required('parent-id') } : {}),
          ...(position !== undefined ? { position } : {}),
        };
        return result(await client.captures.promoteToDocument(id, Object.keys(body).length > 0 ? body : undefined));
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
      case 'settings.patch':
        return result(
          await client.call(api =>
            api.PATCH('/api/v1/settings/preferences', {
              body: {
                ...(text('theme') ? { theme: required('theme') as ApiSchemas['Preferences']['theme'] } : {}),
                ...(text('document-font')
                  ? { documentFont: required('document-font') as ApiSchemas['Preferences']['documentFont'] }
                  : {}),
                ...(text('document-width')
                  ? { documentWidth: required('document-width') as ApiSchemas['Preferences']['documentWidth'] }
                  : {}),
              },
            }),
          ),
        );
      default:
        throw new Error('该命令暂未迁移。');
    }
  } catch (error) {
    const failure = resolveCliFailure(error, uploadRecovery, unknownNextAction);
    stderr(`${JSON.stringify({ schemaVersion: 1, protocol: 'java-opaque-v1', ok: false, error: failure.payload })}\n`);
    return failure.exitCode;
  }
}

export function resolveCliFailure(
  error: unknown,
  uploadRecovery?: { assetId: string; nextAction: string },
  unknownNextAction?: string,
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
      unknownNextAction ??
      '请求已发送，结果未知；请使用相同参数与 operationId 重试或先查询当前状态。';
    const exitCode = unknown
      ? 7
      : status === 401 || error.kind === 'session_required'
        ? 3
        : status === 403
          ? 4
          : status === 404
            ? 5
            : status === 409
              ? 6
              : error.kind === 'abort'
                ? 130
                : 8;
    return {
      exitCode,
      payload: {
        code: unknown ? 'outcome_unknown' : (error.code ?? error.kind),
        ...(unknown ? { outcome: 'unknown', retryable: true, nextAction } : {}),
        ...(uploadRecovery ?? {}),
        message: error.message,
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
