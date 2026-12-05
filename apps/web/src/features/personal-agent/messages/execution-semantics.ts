import { asRecord } from '../../../ui/format-utils';
import {
  cleanPreview,
  normalizeWorkspacePath,
  type ServerExecutionCategory,
  safeHttpUrl,
  safeParseExecutionJson,
} from './execution-tool-meta';

export {
  cleanPreview,
  extractInlineExitCode,
  extractWorkspaceFilePreview,
  formatHumanExecutionPreview,
  formatRawJson,
  isWorkspaceFileTool,
  normalizeWorkspacePath,
  resolveToolIcon,
  type ServerExecutionCategory,
  safeHttpUrl,
  type ToolIconCategory,
  type ToolIconMeta,
} from './execution-tool-meta';

const SEARCH_WEB_TOOLS = new Set(['search', 'web_search', 'web_fetch']);

function domainFromUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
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
  const inputObj = asRecord(safeParseExecutionJson(inputRaw));
  const outputParsed = safeParseExecutionJson(outputRaw);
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
