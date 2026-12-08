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
  autoSend?: boolean | undefined;
}

export interface DocumentDraftSelection {
  request: DocumentDraftRequest;
  title?: string | undefined;
}

export interface TargetRefMeta {
  title: string;
  versionLabel?: string | null | undefined;
}

export interface ReplaceTaskTarget {
  id: string;
  goalRevision: number;
  hasSideEffects?: boolean | undefined;
}

export interface SendOptions {
  workflowTitle?: string | undefined;
  workflow?: AgentDocumentWorkflow | undefined;
  executionInputs?: ExecutionInputs | undefined;
  skillIds?: string[] | undefined;
  expectedSelectionRevision?: number | undefined;
  captures?: Attachment[] | undefined;
  contexts?: Attachment[] | undefined;
  steer?: { id: string; goalRevision: number } | undefined;
  replaceTask?: ReplaceTaskTarget | undefined;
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

/** Copy later edits before selection and keep the source when the destination already has a draft. */
export function handoffAgentDraft(fromScope: string, toScope: string, moveMessage: () => boolean): boolean {
  const sourceKey = agentDraftKey(fromScope);
  const targetKey = agentDraftKey(toScope);
  const source = localStorage.getItem(sourceKey);
  if (source === null || localStorage.getItem(targetKey) !== null) return moveMessage();

  localStorage.setItem(targetKey, source);
  let moved = false;
  try {
    moved = moveMessage();
    return moved;
  } finally {
    try {
      if (localStorage.getItem(targetKey) === source) {
        if (!moved) localStorage.removeItem(targetKey);
        else if (localStorage.getItem(sourceKey) === source) localStorage.removeItem(sourceKey);
      }
    } catch {
      /* At least one copy of the draft remains available. */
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
