import type { BackendComponents } from '@dontskb/api-client';
import type { AgentDocumentWorkflow } from '../conversation/agent-selection';
import type { Attachment } from './attachment-picker';
import type { ComposerInputAsset } from './file-upload-bar';

type ExecutionInputs = BackendComponents['schemas']['AgentExecutionInputs'];
type PostMessageAction = BackendComponents['schemas']['AgentPostMessageRequest']['action'];
type WorkRef = BackendComponents['schemas']['AgentWorkRef'];

export type DocumentDraftRequest = BackendComponents['schemas']['AgentDocumentDraftRequest'];

export interface OutputContext {
  ref: Extract<WorkRef, { refType: 'output' }>;
  title: string;
}

export interface ArticleAction {
  kind: DocumentDraftRequest['kind'];
  source: OutputContext;
}

export interface DocumentDraftSelection {
  request: DocumentDraftRequest;
  title?: string | undefined;
}

export interface TargetRefMeta {
  title: string;
  versionLabel?: string | null | undefined;
}

export interface SendOptions {
  workflow?: AgentDocumentWorkflow | undefined;
  executionInputs?: ExecutionInputs | undefined;
  skillIds?: string[] | undefined;
  expectedSelectionRevision?: number | undefined;
  captures?: Attachment[] | undefined;
  contexts?: Attachment[] | undefined;
  steer?: { id: string; goalRevision: number } | undefined;
  action?: PostMessageAction | undefined;
  targetRef?: WorkRef | undefined;
  targetRefMeta?: TargetRefMeta | undefined;
  rework?: boolean | undefined;
  outputContext?: OutputContext | undefined;
  documentDraft?: DocumentDraftSelection | undefined;
}

export interface AgentDraftSelection {
  id: string;
  text: string;
  documentId: string;
}

interface SelectedSkill {
  id: string;
  name: string;
  builtin?: boolean | undefined;
}

export interface AgentDraft {
  text: string;
  operationId?: string | undefined;
  options?: SendOptions | undefined;
  sendMode?: 'queue' | 'steer';
  selection?: AgentDraftSelection | undefined;
  inputAssets?: ComposerInputAsset[] | undefined;
  selectedSkills?: SelectedSkill[] | undefined;
}

const AGENT_DRAFT_KEY_PREFIX = 'dontskb:personal-agent-draft:v2:';

export function agentDraftKey(scope: string): string {
  return `${AGENT_DRAFT_KEY_PREFIX}${scope}`;
}

export function readAgentDraft(scope: string): AgentDraft {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(agentDraftKey(scope)) ?? 'null');
    if (
      typeof value === 'object' &&
      value !== null &&
      'text' in value &&
      typeof value.text === 'string' &&
      value.text.length <= 18000 &&
      (!('operationId' in value) || typeof value.operationId === 'string')
    ) {
      return value as AgentDraft;
    }
  } catch {
    /* Preserve unreadable records until an explicit user edit. */
  }
  return { text: '' };
}

export function writeAgentDraft(scope: string, draft: AgentDraft): void {
  localStorage.setItem(agentDraftKey(scope), JSON.stringify(draft));
}

export function copyAgentDraftSnapshot(fromScope: string, toScope: string): string | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(agentDraftKey(fromScope));
  } catch {
    return null;
  }
  if (raw) {
    try {
      localStorage.setItem(agentDraftKey(toScope), raw);
    } catch {
      /* Preserve draft storage safely. */
    }
  }
  return raw;
}

export function settleMigratedAgentDraft({
  fromScope,
  toScope,
  migratedRaw,
  outcome,
  switched,
}: {
  fromScope: string;
  toScope: string;
  migratedRaw: string | null;
  outcome: boolean | 'rejected';
  switched: boolean;
}): void {
  const prevKey = agentDraftKey(fromScope);
  const nextKey = agentDraftKey(toScope);
  if (migratedRaw) {
    try {
      const currentNext = localStorage.getItem(nextKey);
      if (currentNext === migratedRaw) {
        const parsed = JSON.parse(migratedRaw) as AgentDraft;
        if (outcome === true) {
          localStorage.setItem(
            nextKey,
            JSON.stringify({
              text: '',
              sendMode: parsed.sendMode,
              inputAssets: [],
              selectedSkills: [],
              options: { contexts: [], captures: [] },
            }),
          );
        } else if (outcome === 'rejected') {
          const { operationId: _removed, ...rest } = parsed;
          localStorage.setItem(nextKey, JSON.stringify(rest));
        }
      }
      if (outcome === true || switched) {
        localStorage.removeItem(prevKey);
      }
    } catch {
      /* Draft cleanup is best-effort. */
    }
  } else if (outcome === true || switched) {
    try {
      localStorage.removeItem(prevKey);
    } catch {
      /* Draft cleanup is best-effort. */
    }
  }
}

export function resolveModelSettingsHref(): string {
  const path =
    typeof window !== 'undefined' && window.location.pathname && window.location.pathname !== '/'
      ? window.location.pathname
      : '/agent';
  return `/settings?section=models&returnTo=${encodeURIComponent(path)}`;
}
