import type { BackendComponents } from '@dontskb/api-client';
import {
  Database,
  FileCode2,
  FilePenLine,
  FileText,
  FolderCog,
  Globe,
  Image as ImageIcon,
  Inbox,
  type LucideIcon,
  MessageCircleQuestionMark,
  Plug,
  Search,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Wrench,
} from 'lucide-react';
import { asRecord } from '../../../ui/format-utils';

export { formatRawJson } from '../../../ui/format-utils';

export type ServerExecutionCategory = BackendComponents['schemas']['AgentExecutionItem']['category'];

export type ToolIconCategory =
  | 'search'
  | 'globe'
  | 'file-text'
  | 'file-code'
  | 'terminal'
  | 'image'
  | 'file-pen'
  | 'inbox'
  | 'folder-cog'
  | 'sliders'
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
  image: ImageIcon,
  'file-pen': FilePenLine,
  inbox: Inbox,
  'folder-cog': FolderCog,
  sliders: SlidersHorizontal,
  plug: Plug,
  question: MessageCircleQuestionMark,
  sparkles: Sparkles,
};

const WORKSPACE_FILE_TOOLS = new Set(['read_file', 'write_file', 'edit_file', 'publish_output']);

const NON_TEXT_RESULT_MARKERS = ['\n[非文本结果]\n', '\n[非文本结果]', '\n[non-text'] as const;

export function safeParseExecutionJson(raw: string): unknown {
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
        category = normalized === 'web_search' || normalized === 'web_fetch' ? 'globe' : 'search';
        break;
      case 'read':
        category =
          normalized === 'read_file'
            ? 'file-code'
            : normalized === 'web_fetch' || normalized === 'manage_blog'
              ? 'globe'
              : normalized === 'capture'
                ? 'inbox'
                : normalized === 'manage_doc'
                  ? 'folder-cog'
                  : normalized === 'workspace'
                    ? 'sliders'
                    : normalized === 'render_diagram'
                      ? 'image'
                      : 'file-text';
        break;
      case 'write':
        category =
          normalized === 'write_file' || normalized === 'edit_file' || normalized === 'publish_output'
            ? 'file-code'
            : normalized === 'capture'
              ? 'inbox'
              : normalized === 'manage_doc'
                ? 'folder-cog'
                : normalized === 'manage_blog'
                  ? 'globe'
                  : normalized === 'workspace'
                    ? 'sliders'
                    : normalized === 'render_diagram'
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

  if (normalized === 'search') {
    fallbackCategory = 'search';
  } else if (normalized === 'web_search' || normalized === 'web_fetch' || normalized === 'manage_blog') {
    fallbackCategory = 'globe';
  } else if (normalized === 'capture') {
    fallbackCategory = 'inbox';
  } else if (normalized === 'manage_doc') {
    fallbackCategory = 'folder-cog';
  } else if (normalized === 'workspace') {
    fallbackCategory = 'sliders';
  } else if (normalized === 'read_doc' || normalized === 'read_ref') {
    fallbackCategory = 'file-text';
  } else if (
    normalized === 'read_file' ||
    normalized === 'write_file' ||
    normalized === 'edit_file' ||
    normalized === 'publish_output'
  ) {
    fallbackCategory = 'file-code';
  } else if (normalized === 'memory') {
    fallbackCategory = 'database';
  } else if (
    normalized === 'load_skill' ||
    normalized === 'delegate_tasks' ||
    normalized === 'manage_schedule' ||
    normalized === 'context_compaction'
  ) {
    fallbackCategory = 'sparkles';
  } else if (normalized === 'execute') {
    fallbackCategory = 'terminal';
  } else if (normalized === 'render_diagram') {
    fallbackCategory = 'image';
  } else if (normalized === 'write_doc' || normalized === 'edit_doc' || normalized === 'create_capture') {
    fallbackCategory = 'file-pen';
  } else if (normalized === 'mcp_discover' || normalized === 'mcp_call') {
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

export function formatHumanExecutionPreview(_toolName: string, preview?: string): string {
  return cleanPreview(preview);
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
  const parsed = asRecord(safeParseExecutionJson(trimmed));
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
