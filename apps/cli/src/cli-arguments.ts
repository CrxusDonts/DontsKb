import { parseArgs } from 'node:util';
import { CliError } from './errors.js';

type Command = {
  description: string;
  args?: string[];
  required?: string[];
  optional?: string[];
  repeatable?: string[];
};

// The parser and help use the same command paths, arguments and accepted options.
const commands: Record<string, Command> = {
  update: {
    description: '检查并升级 CLI 和随包 Skills。--check 只查询当前版本、最新稳定版和更新指引。',
    optional: ['check'],
  },
  'skills.list': { description: '列出随 CLI 交付的 Skills、用途和入口路径。' },
  'skills.show': { description: '读取指定 Skill 的完整说明。', args: ['name'] },
  'skills.install': {
    description: '在选定的 Agent 中启用随包 Skills。--agent 和 --dir 二选一，已存在的自定义 Skill 保留。',
    optional: ['agent', 'dir'],
  },
  'auth.login': {
    description: '设备授权登录，返回账号与服务端地址。--no-browser 供无图形环境使用。',
    optional: ['name', 'no-browser'],
  },
  'auth.status': { description: '查看当前配置保存的登录身份。' },
  'auth.logout': { description: '退出当前配置的设备会话。' },
  'config.use': { description: '将配置绑定到给定服务地址并选为当前配置。', args: ['profile'], required: ['server'] },
  'config.list': { description: '列出本地配置与选中的配置名。' },
  'docs.list': { description: '列出文章。层级关系使用 docs tree。' },
  'docs.tree': { description: '读取知识库的层级结构。' },
  'docs.get': { description: '读取完整原生页面和修订号，保留格式与块身份。', args: ['documentId'] },
  'docs.read': {
    description:
      '分页读取 text、markdown 或 outline。默认 12000 UTF-16 单元，范围 256..64000；续页传 nextCursor，修订冲突后从新修订读取。',
    args: ['documentId'],
    optional: ['view', 'block-id', 'limit', 'cursor'],
  },
  'blocks.get': {
    description: '读取单个完整原生块、父块和修订号，可据此准备局部编辑。',
    args: ['documentId'],
    required: ['block-id'],
  },
  'changes.prepare': {
    description: '校验编辑计划并生成绑定修订的预览与 digest。操作数组需 --base-revision；保存 --out 文件可供提交。',
    args: ['documentId'],
    required: ['file'],
    optional: ['base-revision', 'title', 'operation-id', 'out'],
  },
  'changes.preview': {
    description: '再次核验 prepared 文件的预览。摘要变化时重新读取文章并准备变更。',
    required: ['file'],
  },
  'changes.commit': {
    description: '提交已准备的计划。结果未知时用同一份 prepared 文件核实或重试，保留 operationId。',
    required: ['file'],
  },
  'media.prepare': {
    description: '为指定媒体块准备替换计划，保存 prepared 文件。通过 changes commit 完成。',
    args: ['documentId'],
    required: ['block-id', 'out'],
    optional: ['asset-id', 'source-asset-id', 'preview-asset-id'],
  },
  'schema.edits': {
    description: '离线查看编辑契约。用 --operation replace_text 只查看指定操作的字段及其引用。',
    optional: ['operation'],
  },
  'docs.save': {
    description: '以给定修订替换整篇原生内容。局部修改使用 changes prepare。',
    args: ['documentId'],
    required: ['base-revision', 'file'],
    optional: ['title'],
  },
  'docs.create': {
    description: '创建文章。--markdown-file 与 --file 互斥。需要可重试的写入时使用同一份原生 JSON 和操作号。',
    required: ['title'],
    optional: ['markdown-file', 'file', 'parent-id', 'position', 'operation-id'],
  },
  'docs.move': {
    description: '改变文章位置。--parent-id 指定父级，根级使用 null。',
    args: ['documentId'],
    required: ['position'],
    optional: ['parent-id'],
  },
  'docs.trash': { description: '按修订移入回收站。', args: ['documentId'], required: ['base-revision'] },
  'docs.restore': { description: '按修订从回收站恢复。', args: ['documentId'], required: ['base-revision'] },
  'docs.versions': {
    description: '分页列出不可变历史版本，可用 cursor 续读。',
    args: ['documentId'],
    optional: ['limit', 'cursor'],
  },
  'docs.version': { description: '读取指定历史版本。', args: ['documentId', 'revision'] },
  'docs.restore-version': {
    description: '基于当前修订恢复指定历史版本。',
    args: ['documentId', 'revision'],
    required: ['base-revision'],
  },
  'docs.checkpoint': {
    description: '为指定修订创建版本检查点。',
    args: ['documentId'],
    required: ['base-revision'],
    optional: ['summary'],
  },
  'docs.attachments': { description: '列出已关联的附件。', args: ['documentId'] },
  'docs.attach': { description: '将一个已有资源关联到文章。', args: ['documentId'], required: ['asset-id'] },
  'docs.detach': { description: '解除一个资源与文章的附件关联。', args: ['documentId'], required: ['asset-id'] },
  'docs.backlinks': { description: '列出指向本文的反向链接。', args: ['documentId'] },
  'docs.outbound-links': { description: '列出本文发出的链接。', args: ['documentId'] },
  'docs.tags': { description: '列出文章标签。', args: ['documentId'] },
  'docs.set-tags': {
    repeatable: ['tag-id'],
    description: '整体替换标签集合。传 --tag-id 可重复，或使用 --clear 明确清空。',
    args: ['documentId'],
    optional: ['tag-id', 'clear'],
  },
  'docs.export': { description: '将 Markdown 交换视图写入新的本地文件。', args: ['documentId'], required: ['out'] },
  'docs.preview-markdown': { description: '预览 Markdown 转换后的原生结构。', required: ['file'] },
  'tags.list': { description: '列出知识库文章标签。' },
  'tags.create': { description: '创建文章标签并返回其身份。', required: ['name'] },
  'tags.rename': { description: '按 ID 修改文章标签的名称。', args: ['tagId'], required: ['name'] },
  'tags.delete': { description: '删除指定文章标签。', args: ['tagId'] },
  'search': {
    description: '跨文章、收集卡片分页检索；按需限定范围，使用返回的游标续页。',
    args: ['query'],
    optional: ['scope', 'tag', 'root', 'cursor', 'limit'],
  },
  'captures.create': {
    repeatable: ['tag', 'asset-id'],
    description: '创建收集卡片，至少提供文本、URL 或附件。--entry 与 --entry-file 互斥。',
    optional: ['url', 'text-file', 'title', 'entry', 'entry-file', 'tag', 'asset-id', 'operation-id'],
  },
  'captures.list': {
    description: '分页列出卡片。--view all|pinned|archived|trashed|random；limit 范围 1..50。',
    optional: ['view', 'kind', 'tag', 'q', 'cursor', 'limit'],
  },
  'captures.get': { description: '读取卡片详情、网页快照、理解结果和追记。', args: ['captureId'] },
  'captures.patch': {
    description: '一次修改标题、置顶或归档，可指定修订。--title 与 --clear-title 互斥；至少改变一个字段。',
    args: ['captureId'],
    optional: ['title', 'clear-title', 'pinned', 'archived', 'base-revision'],
  },
  'captures.tag.add': { description: '为卡片添加指定标签。', args: ['captureId', 'tag'] },
  'captures.tag.remove': { description: '从卡片移除指定标签。', args: ['captureId', 'tag'] },
  'captures.entry.add': {
    description: '追加追记。--body、--body-file 二选一。',
    args: ['captureId'],
    optional: ['body', 'body-file'],
  },
  'captures.entry.update': {
    description: '替换指定追记。--body、--body-file 二选一。',
    args: ['captureId', 'entryId'],
    optional: ['body', 'body-file'],
  },
  'captures.entry.delete': { description: '删除指定追记。', args: ['captureId', 'entryId'] },
  'captures.trash': { description: '将卡片移入回收站。', args: ['captureId'] },
  'captures.restore': { description: '从回收站恢复卡片。', args: ['captureId'] },
  'captures.delete': { description: '永久删除已在回收站的卡片。', args: ['captureId'] },
  'captures.refresh-snapshot': { description: '重新排队抓取原网页快照。', args: ['captureId'] },
  'captures.re-enrich': { description: '重新排队执行 AI 理解；完成状态由 captures get 核对。', args: ['captureId'] },
  'captures.promote': {
    description: '将卡片转为正式文章。结果未知时按文章位置与来源核对转正结果。',
    args: ['captureId'],
    optional: ['title', 'parent-id', 'position', 'operation-id'],
  },
  'captures.tags': { description: '列出收集卡片的标签与计数。' },
  'captures.stats': { description: '读取收集箱各视图的计数。' },
  'assets.upload': {
    description: '上传私有资源。已获资源 ID 时通过 --resume-asset-id 恢复。',
    args: ['file'],
    optional: ['mime-type', 'resume-asset-id'],
  },
  'assets.get': { description: '读取资源状态和元数据。', args: ['assetId'] },
  'assets.download': { description: '将私有资源下载到新的本地文件。', args: ['assetId'], required: ['out'] },
  'navigation.get': { description: '读取当前账号的导航。' },
  'navigation.favorite': {
    description: '设置文章收藏状态，取 true 或 false。',
    args: ['documentId'],
    required: ['favorite'],
  },
  'navigation.visit': { description: '记录一次访问。', args: ['documentId'] },
  'settings.get': { description: '读取偏好设置。' },
  'settings.patch': {
    description: '只修改明确给出的界面偏好。',
    optional: ['theme', 'document-font', 'document-width'],
  },
  'exchange.preview': { description: '预览导入内容，取得绑定原文件的 digest。', required: ['file'], optional: ['out'] },
  'exchange.confirm': {
    description: '正式导入同一份文件。结果未知时用 exchange operation 查询。',
    required: ['file', 'digest', 'operation-id'],
  },
  'exchange.operation': { description: '按原操作号读取导入结果。', args: ['operationId'] },
  'exchange.export': {
    repeatable: ['document-id'],
    description: '将选中的文章导出为新的本地归档，可包含子页面。',
    required: ['document-id', 'out'],
    optional: ['include-descendants'],
  },
};
const globalOptions = ['config-dir', 'profile', 'server', 'format', 'timeout', 'help', 'version'];
const multiple = new Set(Object.values(commands).flatMap(command => command.repeatable ?? []));
const booleans = ['check', 'clear-title', 'clear', 'help', 'version', 'no-browser', 'include-descendants'];
const allOptions = Object.fromEntries(
  [
    ...new Set([
      ...globalOptions,
      ...Object.values(commands).flatMap(c => [...(c.required ?? []), ...(c.optional ?? [])]),
    ]),
  ].map(key => [
    key,
    {
      type: booleans.includes(key) ? ('boolean' as const) : ('string' as const),
      ...(multiple.has(key) ? { multiple: true } : {}),
    },
  ]),
);

const preferences = {
  theme: ['system', 'light', 'dark'],
  'document-font': ['sans', 'serif'],
  'document-width': ['standard', 'wide'],
} as const;
const optionValues: Record<string, readonly string[]> = {
  ...preferences,
  agent: ['codex', 'claude', 'pi'],
  pinned: ['true', 'false'],
  archived: ['true', 'false'],
  favorite: ['true', 'false'],
};

function commandHelp(name: string, spec: Command) {
  function option(key: string) {
    const value = key.endsWith('-file') || key === 'out' ? 'file' : (optionValues[key]?.join('|') ?? key);
    return booleans.includes(key) ? '--' + key : `--${key} <${value}>${spec.repeatable?.includes(key) ? '…' : ''}`;
  }
  const usage = [
    'dontskb',
    name.replaceAll('.', ' '),
    ...(spec.args ?? []).map(arg => `<${arg}>`),
    ...(spec.required ?? []).map(option),
    ...(spec.optional ?? []).map(key => `[${option(key)}]`),
  ];
  return usage.join(' ') + '\n  ' + spec.description;
}

export function parseCliArguments(argv: string[], version: string) {
  const parsed = parseArgs({ args: argv, options: allOptions, allowPositionals: true, strict: true, tokens: true });
  const seen = new Set<string>();
  for (const token of parsed.tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name) && !multiple.has(token.name)) {
      throw new CliError('usage', `--${token.name} 只接受一个值。`);
    }
    seen.add(token.name);
  }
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
  const ids = (key: string): string[] => {
    const items = (values[key] as string[] | undefined) ?? [];
    if (items.some(item => !item.trim())) throw new CliError('usage', `--${key} 需要非空值。`);
    return items;
  };
  function preference<K extends keyof typeof preferences>(key: K): (typeof preferences)[K][number] | undefined {
    const value = optionalText(key);
    if (value === undefined) return undefined;
    const allowed = preferences[key];
    const match = allowed.find(choice => choice === value);
    if (match === undefined) throw new CliError('usage', `--${key} 可选值为 ${allowed.join('、')}。`);
    return match;
  }
  if (values.version) return { kind: 'output' as const, output: `${version}\n` };
  const words = parsed.positionals;
  const paths = Object.keys(commands);
  const key = paths.find(path => path.split('.').every((part, i) => part === words[i]));
  const prefix = words.join('.');
  const children = paths.filter(path => !prefix || path.startsWith(prefix + '.'));
  if (!key && !children.length) throw new CliError('usage', '不支持该命令，请运行 --help 查看可用命令。');
  if (values.help || !key) {
    const selected = key ? [key] : children;
    const lines =
      key || prefix
        ? selected.map(name => commandHelp(name, commands[name]!))
        : [...new Set(paths.map(path => path.split('.')[0]!))].map(group => {
            const children = paths.filter(path => path.startsWith(group + '.'));
            return children.length
              ? group + '  ' + children.map(path => path.slice(group.length + 1).replaceAll('.', ' ')).join(' · ')
              : commandHelp(group, commands[group]!);
          });
    if (!prefix) lines.push('使用 dontskb <命令> --help 查看参数、示例值和用途。');
    return {
      kind: 'output' as const,
      output:
        'DontsApp CLI (独立 java-v1 配置与凭据)\n' +
        lines.join('\n') +
        '\n全局选项: --config-dir <dir> --profile <name> --server <origin> --format json --timeout <秒> --version --help\n',
    };
  }
  if (text('format') !== undefined && required('format') !== 'json')
    throw new CliError('usage', '当前仅支持 --format json。');
  const spec = commands[key]!;
  const allowed = [...globalOptions, ...(spec.required ?? []), ...(spec.optional ?? [])];
  for (const [option, raw] of Object.entries(values)) {
    if (!allowed.includes(option))
      throw new CliError('usage', `该命令不接受 --${option}。`, { nextAction: commandHelp(key, spec) });
    if (Array.isArray(raw) && !spec.repeatable?.includes(option)) {
      if (raw.length !== 1)
        throw new CliError('usage', `--${option} 只接受一个值。`, { nextAction: commandHelp(key, spec) });
      values[option] = raw[0];
    }
  }
  const args = words.slice(key.split('.').length);
  if (args.length !== (spec.args?.length ?? 0) || args.some(arg => !arg.trim())) {
    throw new CliError('usage', '位置参数不匹配。', { nextAction: commandHelp(key, spec) });
  }
  for (const option of spec.required ?? []) {
    const value = values[option];
    if (value === undefined || (typeof value === 'string' && !value.trim()))
      throw new CliError('usage', `缺少 --${option}。`, { nextAction: commandHelp(key, spec) });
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
    preference,
    integer,
    nullable,
    ids,
  };
}
