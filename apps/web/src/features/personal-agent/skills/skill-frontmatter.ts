import type { AgentSkillSourceKind } from './agent-skills-api';

export const SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const MAX_SKILL_NAME_LENGTH = 64;
export const MAX_SKILL_DESCRIPTION_LENGTH = 2048;
export const MAX_SKILL_MD_BYTES = 512 * 1024;
export const MAX_SKILL_FILE_BYTES = 512 * 1024;
export const MAX_SKILL_TOTAL_BYTES = 10 * 1024 * 1024;
export const MAX_SKILL_FILES = 500;
export const MAX_SKILL_ZIP_BYTES = 6 * 1024 * 1024;
export const MAX_SELECTED_SKILLS = 5;

export const SKILL_ALLOWED_EXTENSIONS = [
  '.md',
  '.markdown',
  '.txt',
  '.py',
  '.sh',
  '.bash',
  '.zsh',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.json',
  '.jsonc',
  '.yaml',
  '.yml',
  '.toml',
  '.csv',
  '.tsv',
  '.sql',
  '.css',
  '.scss',
  '.html',
  '.htm',
  '.svg',
  '.xml',
  '.cfg',
  '.ini',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.jinja',
  '.j2',
  '.hbs',
  '.tmpl',
  '.mmd',
  '.mermaid',
  '.puml',
  '.drawio',
] as const;

const ALLOWED_EXTENSION_SET = new Set<string>(SKILL_ALLOWED_EXTENSIONS);
const UTF8_ENCODER = new TextEncoder();
const GITHUB_SHORTHAND_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_.-]{1,100}$/;

export function utf8ByteLength(text: string): number {
  return UTF8_ENCODER.encode(text).length;
}

export function formatSkillBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes >= 1024 * 1024) {
    const mib = bytes / (1024 * 1024);
    return mib >= 100 ? `${Math.round(mib)} MiB` : `${mib.toFixed(1).replace(/\.0$/, '')} MiB`;
  }
  const kib = bytes / 1024;
  return kib >= 100 ? `${Math.round(kib)} KiB` : `${kib.toFixed(1).replace(/\.0$/, '')} KiB`;
}

export function validateSkillImportUrlInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '请粘贴 GitHub 仓库地址（如 owner/repo）或公开 HTTPS 链接。';
  if (trimmed.length > 1024) return '链接长度不能超过 1024 个字符。';
  if (GITHUB_SHORTHAND_PATTERN.test(trimmed)) {
    const [owner, repo] = trimmed.split('/');
    if (owner === '.' || owner === '..' || repo === '.' || repo === '..') {
      return 'GitHub 仓库格式无效，请使用 owner/repo。';
    }
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '仅支持公开 HTTPS 链接或 GitHub owner/repo 简写。';
  } catch {
    return '链接格式无效，请输入 GitHub 仓库地址、owner/repo 或完整 HTTPS 链接。';
  }
  return null;
}

export function formatSkillSourceLabel(sourceKind: AgentSkillSourceKind): string {
  switch (sourceKind) {
    case 'builtin':
      return '内置';
    case 'manual':
      return '手动创建';
    case 'upload_md':
      return 'SKILL.md';
    case 'upload_zip':
      return 'ZIP 包';
    case 'url':
      return '链接导入';
  }
}

export function validateSkillName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return '请填写技能名称。';
  if (trimmed.length > MAX_SKILL_NAME_LENGTH) return `技能名称不能超过 ${MAX_SKILL_NAME_LENGTH} 个字符。`;
  if (!SKILL_NAME_PATTERN.test(trimmed)) {
    return '名称只能包含小写字母、数字、连字符或下划线，且须以字母或数字开头。';
  }
  return null;
}

export function validateSkillDescription(description: string): string | null {
  const trimmed = description.trim();
  if (!trimmed) return '请填写技能简介，帮助 Agent 判断何时加载此技能。';
  if (trimmed.length > MAX_SKILL_DESCRIPTION_LENGTH) {
    return `技能简介不能超过 ${MAX_SKILL_DESCRIPTION_LENGTH} 个字符。`;
  }
  return null;
}

export function validateSkillFilePath(rawPath: string, existingPaths: readonly string[] = []): string | null {
  const path = rawPath.trim();
  if (!path) return '请填写附带文件路径，例如 references/guide.md。';
  if (path.length > 200) return '文件路径不能超过 200 个字符。';
  if (path.startsWith('/') || path.includes('\\')) return '请使用相对 POSIX 路径，不能以 / 开头或包含反斜杠。';
  if (/[\u0000-\u001f\u007f]/.test(path)) return '文件路径不能包含控制字符。';
  if (path.toLowerCase() === 'skill.md') return '不能与根文件 SKILL.md 重名。';

  const segments = path.split('/');
  if (segments.length > 7) return '目录层级不能超过 6 层。';
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return '路径中不能包含空段、. 或 ..。';
    if (segment.startsWith('.')) return '不允许上传或创建隐藏文件（以 . 开头）。';
  }

  const fileName = segments[segments.length - 1] ?? '';
  const dot = fileName.lastIndexOf('.');
  const ext = dot > 0 ? fileName.slice(dot).toLowerCase() : '';
  if (!ext || !ALLOWED_EXTENSION_SET.has(ext)) {
    return `暂不支持该文件扩展名，仅允许文本与脚本（${SKILL_ALLOWED_EXTENSIONS.slice(0, 8).join('、')} 等）。`;
  }

  if (existingPaths.some(existing => existing.toLowerCase() === path.toLowerCase())) {
    return '已存在同名附带文件。';
  }

  return null;
}

export interface ParsedSkillMd {
  name: string;
  description: string;
  body: string;
  extraFrontmatter: string;
  hasFrontmatter: boolean;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

export function parseSkillMd(raw: string): ParsedSkillMd {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/.exec(normalized);
  if (!match) {
    return {
      name: '',
      description: '',
      body: normalized.trimStart(),
      extraFrontmatter: '',
      hasFrontmatter: false,
    };
  }

  const header = match[1] ?? '';
  const body = (match[2] ?? '').replace(/^\n+/, '');
  const lines = header.split('\n');
  let name = '';
  let description = '';
  const extraLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const fieldMatch = /^(name|description)\s*:\s*(.*)$/.exec(line);
    if (!fieldMatch) {
      extraLines.push(line);
      continue;
    }
    const key = fieldMatch[1];
    const rest = fieldMatch[2] ?? '';
    let value: string;
    if (/^[|>][-+]?$/.test(rest.trim())) {
      const style = rest.trim()[0];
      const blockLines: string[] = [];
      let baseIndent: number | null = null;
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1] ?? '';
        if (!nextLine.trim()) {
          blockLines.push('');
          i++;
          continue;
        }
        const indentMatch = /^( +)/.exec(nextLine);
        if (!indentMatch) break;
        const indent = indentMatch[1]!.length;
        if (baseIndent === null) baseIndent = indent;
        if (indent < baseIndent) break;
        blockLines.push(nextLine.slice(baseIndent));
        i++;
      }
      value = style === '>' ? blockLines.join(' ').replace(/\s+/g, ' ').trim() : blockLines.join('\n').trim();
    } else {
      value = unquoteYamlScalar(rest);
    }

    if (key === 'name') name = value;
    else description = value;
  }

  return {
    name,
    description,
    body,
    extraFrontmatter: extraLines.filter(line => line.trim().length > 0).join('\n'),
    hasFrontmatter: true,
  };
}

function formatYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '""';
  const needsQuotes =
    /[\n\r\t:"'#[\]{}&*!|>%@`,?]/.test(trimmed) ||
    trimmed.startsWith('-') ||
    trimmed.startsWith(' ') ||
    trimmed.endsWith(' ') ||
    /^(true|false|null|yes|no|~)$/i.test(trimmed);
  return needsQuotes ? JSON.stringify(trimmed) : trimmed;
}

export function composeSkillMd({
  name,
  description,
  body,
  extraFrontmatter,
}: {
  name: string;
  description: string;
  body: string;
  extraFrontmatter?: string | undefined;
}): string {
  const headerLines = [`name: ${formatYamlScalar(name)}`, `description: ${formatYamlScalar(description)}`];
  const extra = extraFrontmatter?.trim();
  if (extra) headerLines.push(extra);
  const cleanBody = body.replace(/\r\n?/g, '\n').trimStart();
  return `---\n${headerLines.join('\n')}\n---\n\n${cleanBody}`;
}

export const DEFAULT_NEW_SKILL_MD = composeSkillMd({
  name: '',
  description: '',
  body: '# 使用说明\n\n描述执行步骤、注意事项与期望输出格式。\n',
});
