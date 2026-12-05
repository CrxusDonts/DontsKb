import type { BackendComponents } from '@dontskb/api-client';
import {
  Database,
  Eye,
  FileCode2,
  FilePenLine,
  FileText,
  Globe,
  Image as ImageIcon,
  type LucideIcon,
  MessageCircleQuestionMark,
  Plug,
  Search,
  Sparkles,
  Terminal,
  Wrench,
} from 'lucide-react';

export type ServerExecutionCategory = BackendComponents['schemas']['AgentExecutionItem']['category'];

export type ToolIconCategory =
  | 'search'
  | 'globe'
  | 'file-text'
  | 'file-code'
  | 'terminal'
  | 'eye'
  | 'image'
  | 'file-pen'
  | 'plug'
  | 'question'
  | 'sparkles'
  | 'database'
  | 'wrench';

export interface ToolIconMeta {
  category: ToolIconCategory;
  Icon: LucideIcon;
}

const TOOL_ICON_MAP: Record<ToolIconCategory, LucideIcon> = {
  database: Database,
  wrench: Wrench,
  search: Search,
  globe: Globe,
  'file-text': FileText,
  'file-code': FileCode2,
  terminal: Terminal,
  eye: Eye,
  image: ImageIcon,
  'file-pen': FilePenLine,
  plug: Plug,
  question: MessageCircleQuestionMark,
  sparkles: Sparkles,
};

const WORKSPACE_FILE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'read_file',
  'publish_workspace_output',
  'inspect_sandbox_image',
]);

const SEARCH_WEB_TOOLS = new Set([
  'tavily_search',
  'search_knowledge',
  'tavily_extract',
  'tavily_crawl',
  'tavily_research',
  'tavily_research_result',
]);

export function resolveToolIcon(toolName: string, serverCategory?: ServerExecutionCategory): ToolIconMeta {
  const normalized = toolName.startsWith('preparing:') ? toolName.slice('preparing:'.length) : toolName;
  let category: ToolIconCategory | null = null;

  // Prefer server-authoritative category first while preserving finer sub-icons for specialized tools.
  if (serverCategory) {
    switch (serverCategory) {
      case 'terminal':
        category = 'terminal';
        break;
      case 'mcp':
        category = 'plug';
        break;
      case 'search':
        category =
          normalized === 'web_search' ||
          normalized === 'tavily_extract' ||
          normalized === 'tavily_crawl' ||
          normalized.startsWith('tavily_research')
            ? 'globe'
            : 'search';
        break;
      case 'read':
        category =
          normalized === 'read_file' || normalized === 'list_files' || normalized === 'sync_materials_to_sandbox'
            ? 'file-code'
            : normalized === 'inspect_sandbox_image' ||
                normalized === 'inspect_document_artifact' ||
                normalized === 'inspect_document_candidate'
              ? 'eye'
              : 'file-text';
        break;
      case 'write':
        category =
          normalized === 'write_file' || normalized === 'edit_file' || normalized === 'publish_workspace_output'
            ? 'file-code'
            : normalized === 'prepare_document_artifact' || normalized === 'revise_document_artifact'
              ? 'image'
              : 'file-pen';
        break;
      case 'memory':
        category = 'database';
        break;
      case 'delegation':
      case 'schedule':
      case 'compaction':
        category = 'sparkles';
        break;
      case 'other':
        category = null;
        break;
    }
  }

  if (category) {
    return { category, Icon: TOOL_ICON_MAP[category] };
  }

  let fallbackCategory: ToolIconCategory = 'wrench';

  if (
    normalized === 'tavily_search' ||
    normalized === 'search_knowledge' ||
    normalized === 'search_references' ||
    normalized === 'grep_files' ||
    normalized === 'glob_files'
  ) {
    fallbackCategory = 'search';
  } else if (
    normalized === 'web_search' ||
    normalized === 'tavily_extract' ||
    normalized === 'tavily_crawl' ||
    normalized.startsWith('tavily_research')
  ) {
    fallbackCategory = 'globe';
  } else if (
    normalized.startsWith('read_document') ||
    normalized === 'open_reference' ||
    normalized === 'read_execution_result' ||
    normalized === 'get_document_capabilities' ||
    normalized === 'read_capture' ||
    normalized === 'read_block_source' ||
    normalized === 'create_capture_note'
  ) {
    fallbackCategory = 'file-text';
  } else if (
    normalized === 'write_file' ||
    normalized === 'edit_file' ||
    normalized === 'read_file' ||
    normalized === 'publish_workspace_output' ||
    normalized === 'list_files' ||
    normalized === 'sync_materials_to_sandbox'
  ) {
    fallbackCategory = 'file-code';
  } else if (normalized === 'sql.query' || normalized === 'query_database') {
    fallbackCategory = 'database';
  } else if (normalized === 'load_skill_through_path') {
    fallbackCategory = 'sparkles';
  } else if (normalized === 'execute') {
    fallbackCategory = 'terminal';
  } else if (
    normalized === 'inspect_sandbox_image' ||
    normalized === 'inspect_document_artifact' ||
    normalized === 'inspect_document_candidate'
  ) {
    fallbackCategory = 'eye';
  } else if (normalized === 'prepare_document_artifact' || normalized === 'revise_document_artifact') {
    fallbackCategory = 'image';
  } else if (
    normalized === 'prepare_document_create' ||
    normalized === 'prepare_document_edit' ||
    normalized === 'revise_document_candidate' ||
    normalized === 'apply_document_candidate' ||
    normalized === 'plan_enter' ||
    normalized === 'plan_write'
  ) {
    fallbackCategory = 'file-pen';
  } else if (
    normalized === 'list_connection_tools' ||
    normalized === 'query_connection' ||
    normalized === 'list_connection_actions' ||
    normalized === 'prepare_connection_action' ||
    normalized.startsWith('mcp_')
  ) {
    fallbackCategory = 'plug';
  } else if (normalized === 'ask_user') {
    fallbackCategory = 'question';
  }

  return { category: fallbackCategory, Icon: TOOL_ICON_MAP[fallbackCategory] };
}

export function cleanPreview(text?: string): string {
  const trimmed = text?.trim() ?? '';
  if (!trimmed || trimmed.startsWith('{') || trimmed.startsWith('[')) return '';
  return trimmed.replace(/\s+/g, ' ');
}

const CAPABILITY_TOPIC_LABELS: Record<string, string> = {
  media: '媒体与附件',
  rich_blocks: '图表与思维导图',
  'rich-blocks': '图表与思维导图',
  structure: '正文结构',
  markdown: 'Markdown 语法',
  links: '双向引用',
  tables: '表格格式',
  code: '代码块',
  all: '全部格式能力',
  overview: '全部格式能力',
};

/**
 * Turns raw internal capability slugs (e.g. `get_document_capabilities` preview `"media"`)
 * into readable Chinese without altering real user queries, titles, or file paths.
 */
export function formatHumanExecutionPreview(toolName: string, preview?: string): string {
  const cleaned = cleanPreview(preview);
  if (!cleaned) return '';
  const normalizedTool = toolName.startsWith('preparing:') ? toolName.slice('preparing:'.length) : toolName;
  if (normalizedTool === 'get_document_capabilities') {
    const tokens = cleaned
      .split(/[,，、/\s]+/)
      .map(part => part.trim())
      .filter(Boolean);
    if (tokens.length > 0 && tokens.every(token => CAPABILITY_TOPIC_LABELS[token.toLowerCase()] !== undefined)) {
      return [...new Set(tokens.map(token => CAPABILITY_TOPIC_LABELS[token.toLowerCase()]!))].join('、');
    }
  }
  return cleaned;
}

export function normalizeWorkspacePath(raw: string): string {
  let path = raw.trim();
  path = path.replace(/^\/home\/user\/workspace\/+/i, '');
  path = path.replace(/^\/workspace\/+/i, '');
  path = path.replace(/^\.\//, '');
  return path.replace(/^\/+/, '');
}

export function isWorkspaceFileTool(toolName: string): boolean {
  return WORKSPACE_FILE_TOOLS.has(toolName);
}

export function extractInlineExitCode(outputPreview?: string): number | null {
  if (!outputPreview) return null;
  const trimmed = outputPreview.trim();
  if (!trimmed) return null;
  const parsed = asRecord(safeParseJson(trimmed));
  if (parsed) {
    const raw = parsed.exitCode ?? parsed.exit_code ?? parsed.code;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  }
  const match = /(?:exit[ _]?code|exit|status)\s*[:=]?\s*(-?\d+)/i.exec(trimmed);
  if (match) {
    const value = Number(match[1]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

export function extractWorkspaceFilePreview(
  toolName: string,
  preview?: string,
  workspacePath?: string,
): { filePath: string; extraText?: string } | null {
  if (workspacePath?.trim()) {
    const normalizedServerPath = normalizeWorkspacePath(workspacePath);
    if (normalizedServerPath) return { filePath: normalizedServerPath };
  }
  if (!WORKSPACE_FILE_TOOLS.has(toolName)) return null;
  const cleaned = cleanPreview(preview);
  if (!cleaned) return null;

  if (cleaned.includes(' · ')) {
    const [prefix, ...rest] = cleaned.split(' · ');
    const candidate = rest.join(' · ').trim();
    if (candidate) {
      return {
        filePath: normalizeWorkspacePath(candidate),
        ...(prefix?.trim() ? { extraText: prefix.trim() } : {}),
      };
    }
  }

  const normalized = normalizeWorkspacePath(cleaned);
  return normalized ? { filePath: normalized } : null;
}

export function formatRawJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function safeHttpUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
  } catch {
    return null;
  }
  return null;
}

function domainFromUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

const NON_TEXT_RESULT_MARKERS = ['\n[非文本结果]\n', '\n[非文本结果]', '\n[non-text'] as const;

function safeParseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let cut = trimmed.length;
  for (const marker of NON_TEXT_RESULT_MARKERS) {
    const markerIndex = trimmed.indexOf(marker);
    if (markerIndex > 0 && markerIndex < cut) cut = markerIndex;
  }
  const candidate = cut < trimmed.length ? trimmed.slice(0, cut).trim() : trimmed;
  if (!candidate.startsWith('{') && !candidate.startsWith('[')) return null;
  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function firstString(record: Record<string, unknown> | null, keys: string[]): string {
  if (!record) return '';
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

function firstRawString(record: Record<string, unknown> | null, keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

export interface DiagnosticEntry {
  path?: string;
  message: string;
  expected?: string;
}

function extractDiagnostics(record: Record<string, unknown> | null): DiagnosticEntry[] {
  if (!record) return [];
  const rawList = Array.isArray(record.diagnostics)
    ? record.diagnostics
    : Array.isArray(record.issues)
      ? record.issues
      : null;
  if (!rawList) return [];
  const entries: DiagnosticEntry[] = [];
  for (const entry of rawList) {
    if (typeof entry === 'string' && entry.trim()) {
      entries.push({ message: entry.trim() });
      continue;
    }
    const obj = asRecord(entry);
    if (!obj) continue;
    const message = firstString(obj, ['message', 'error', 'expected', 'code']);
    if (!message) continue;
    const path = firstString(obj, ['path', 'field']);
    const expected = firstString(obj, ['expected']);
    entries.push({
      ...(path ? { path } : {}),
      message,
      ...(expected && expected !== message ? { expected } : {}),
    });
  }
  return entries;
}

export interface TerminalDetailView {
  kind: 'terminal';
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  diagnostics: DiagnosticEntry[];
}

export interface FileDetailView {
  kind: 'file';
  mode: 'write' | 'edit' | 'read';
  filePath: string;
  code?: string;
  oldCode?: string;
  newCode?: string;
  rangeLabel?: string;
  note?: string;
  diagnostics: DiagnosticEntry[];
}

export interface SearchResultSnippet {
  title: string;
  url: string | null;
  domain: string | null;
  snippet: string;
}

export interface SearchDetailView {
  kind: 'search';
  query?: string;
  urls: string[];
  items: SearchResultSnippet[];
  excerpt?: string;
  diagnostics: DiagnosticEntry[];
}

export interface GenericDetailView {
  kind: 'generic';
  diagnostics: DiagnosticEntry[];
}

export type ParsedExecutionDetail = TerminalDetailView | FileDetailView | SearchDetailView | GenericDetailView;

export interface ExecutionDetailServerHints {
  category?: ServerExecutionCategory | undefined;
  workspacePath?: string | undefined;
  exitCode?: number | undefined;
}

export function parseExecutionDetail(
  toolName: string,
  inputRaw: string,
  outputRaw: string,
  previewFallback?: string,
  serverHints?: ExecutionDetailServerHints,
): ParsedExecutionDetail {
  const inputObj = asRecord(safeParseJson(inputRaw));
  const outputParsed = safeParseJson(outputRaw);
  const outputObj = asRecord(outputParsed);
  const diagnostics = extractDiagnostics(outputObj);

  if (toolName === 'execute' || serverHints?.category === 'terminal') {
    const rawCommand =
      firstString(inputObj, ['command', 'cmd']) ||
      (!inputObj && inputRaw.trim() && !inputRaw.trim().startsWith('{') ? inputRaw.trim() : '') ||
      cleanPreview(previewFallback);
    const command = rawCommand.replace(/^\$\s*/, '');

    let exitCode: number | null =
      typeof serverHints?.exitCode === 'number' && Number.isFinite(serverHints.exitCode) ? serverHints.exitCode : null;
    let stdout = '';
    let stderr = '';

    if (outputObj) {
      if (exitCode === null) {
        const codeRaw = outputObj.exitCode ?? outputObj.exit_code ?? outputObj.code;
        if (typeof codeRaw === 'number' && Number.isFinite(codeRaw)) exitCode = codeRaw;
      }
      stdout = firstRawString(outputObj, ['stdout', 'output', 'result', 'text']) ?? '';
      const rawErr = outputObj.stderr;
      if (typeof rawErr === 'string') {
        stderr = rawErr;
      } else if (typeof outputObj.error === 'string') {
        stderr = outputObj.error;
      } else {
        const errObj = asRecord(outputObj.error);
        stderr = firstString(errObj, ['message', 'error']);
      }
      if (!stdout && !stderr) {
        stdout = firstString(outputObj, ['message', 'summary']);
      }
    } else if (outputRaw.trim()) {
      const text = outputRaw.trim();
      const match = /^(?:exit[ _]?code|status)\s*[:=]\s*(-?\d+)\s*(?:\n|$)/i.exec(text);
      if (match) {
        if (exitCode === null) exitCode = Number(match[1]);
        stdout = text.slice(match[0].length).trimStart();
      } else {
        stdout = text;
      }
    }

    return {
      kind: 'terminal',
      command,
      exitCode,
      stdout: stdout.replace(/\n$/, ''),
      stderr: stderr.replace(/\n$/, ''),
      diagnostics,
    };
  }

  if (toolName === 'write_file' || toolName === 'edit_file' || toolName === 'read_file') {
    const rawPath =
      serverHints?.workspacePath?.trim() ||
      firstString(inputObj, ['path', 'file_path', 'filePath', 'workspacePath', 'sandboxPath']) ||
      cleanPreview(previewFallback);
    const filePath = rawPath ? normalizeWorkspacePath(rawPath) : '';

    if (toolName === 'write_file') {
      const code = firstRawString(inputObj, ['content', 'text', 'body']);
      const note = outputObj
        ? firstString(outputObj, ['message', 'summary', 'error'])
        : outputRaw.trim() && !outputRaw.trim().startsWith('{')
          ? outputRaw.trim()
          : '';
      return {
        kind: 'file',
        mode: 'write',
        filePath,
        ...(code !== undefined ? { code } : {}),
        ...(note ? { note } : {}),
        diagnostics,
      };
    }

    if (toolName === 'edit_file') {
      const oldCode = firstRawString(inputObj, ['old_str', 'old_string', 'oldText', 'search']);
      const newCode = firstRawString(inputObj, ['new_str', 'new_string', 'newText', 'replace', 'content']);
      const note = outputObj
        ? firstString(outputObj, ['message', 'summary', 'error'])
        : outputRaw.trim() && !outputRaw.trim().startsWith('{')
          ? outputRaw.trim()
          : '';
      return {
        kind: 'file',
        mode: 'edit',
        filePath,
        ...(oldCode !== undefined ? { oldCode } : {}),
        ...(newCode !== undefined ? { newCode } : {}),
        ...(note ? { note } : {}),
        diagnostics,
      };
    }

    // read_file
    const offset = inputObj?.offset ?? inputObj?.start_line ?? inputObj?.startLine;
    const limit = inputObj?.limit ?? inputObj?.end_line ?? inputObj?.endLine;
    const rangeParts: string[] = [];
    if (typeof offset === 'number') rangeParts.push(`起始 ${offset}`);
    if (typeof limit === 'number') rangeParts.push(`行数 ${limit}`);
    const code = outputObj
      ? firstRawString(outputObj, ['content', 'text', 'output'])
      : outputRaw.trim() && !outputRaw.trim().startsWith('{')
        ? outputRaw
        : undefined;
    const note = !code && outputObj ? firstString(outputObj, ['message', 'summary', 'error']) : '';
    return {
      kind: 'file',
      mode: 'read',
      filePath,
      ...(rangeParts.length > 0 ? { rangeLabel: rangeParts.join(' · ') } : {}),
      ...(code !== undefined ? { code } : {}),
      ...(note ? { note } : {}),
      diagnostics,
    };
  }

  if (SEARCH_WEB_TOOLS.has(toolName) || serverHints?.category === 'search') {
    const query = firstString(inputObj, ['query', 'q', 'input']);
    const urls: string[] = [];
    const singleUrl = firstString(inputObj, ['url']);
    if (singleUrl) urls.push(singleUrl);
    if (Array.isArray(inputObj?.urls)) {
      for (const candidate of inputObj.urls) {
        if (typeof candidate === 'string' && candidate.trim() && !urls.includes(candidate.trim())) {
          urls.push(candidate.trim());
        }
      }
    }
    if (!query && urls.length === 0) {
      const fallback = cleanPreview(previewFallback);
      if (fallback) {
        if (/^https?:\/\//i.test(fallback)) urls.push(fallback);
      }
    }

    const items: SearchResultSnippet[] = [];
    const rawItems = outputObj
      ? (outputObj.sources ?? outputObj.results ?? outputObj.items ?? outputObj.hits ?? outputObj.documents)
      : Array.isArray(outputParsed)
        ? outputParsed
        : null;
    if (Array.isArray(rawItems)) {
      for (const rawEntry of rawItems.slice(0, 6)) {
        const entry = asRecord(rawEntry);
        if (!entry) continue;
        const url = safeHttpUrl(entry.url ?? entry.href ?? entry.link);
        const title = firstString(entry, ['title', 'name', 'documentTitle']) || domainFromUrl(url) || '';
        const snippet = firstString(entry, ['snippet', 'summary', 'content', 'excerpt', 'text'])
          .replace(/\s+/g, ' ')
          .slice(0, 220);
        if (!title && !snippet && !url) continue;
        items.push({
          title: title || url || '结果条目',
          url,
          domain: firstString(entry, ['domain']) || domainFromUrl(url),
          snippet,
        });
      }
    }

    let excerpt = '';
    if (outputObj) {
      excerpt = firstString(outputObj, ['report', 'answer', 'summary', 'content', 'text', 'message']);
    } else if (outputRaw.trim() && !outputRaw.trim().startsWith('{') && !outputRaw.trim().startsWith('[')) {
      excerpt = outputRaw.trim();
    }

    return {
      kind: 'search',
      ...(query ? { query } : {}),
      urls,
      items,
      ...(excerpt ? { excerpt } : {}),
      diagnostics,
    };
  }

  return { kind: 'generic', diagnostics };
}
