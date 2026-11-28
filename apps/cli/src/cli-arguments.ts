import { parseArgs } from 'node:util';
import { CliError } from './errors.js';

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

export function parseCliArguments(argv: string[], version: string) {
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
  if (values.version) return { kind: 'output' as const, output: `${version}\n` };
  if (
    values.help ||
    parsed.positionals.length === 0 ||
    (parsed.positionals.length === 1 && parsed.positionals[0] === 'captures')
  ) {
    return { kind: 'output' as const, output: parsed.positionals[0] === 'captures' ? CAPTURES_HELP : HELP };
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
  return {
    kind: 'command' as const,
    key,
    args,
    values,
    text,
    required,
    optionalText,
    optionalTrimmed,
    integer,
    nullable,
    ids,
    single,
  };
}
