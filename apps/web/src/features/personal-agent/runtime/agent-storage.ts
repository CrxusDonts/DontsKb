import type { BackendComponents } from '@dontskb/api-client';
import type { ApprovalMode } from '../composer/agent-approval-control';
import type { ReasoningEffort } from '../composer/effort-options';

export type AgentQueueAction = BackendComponents['schemas']['AgentQueueAction'];

export interface PendingCreateIntent {
  operationId: string;
  initialModelSelection?: BackendComponents['schemas']['AgentModelSelection'];
  initialApprovalMode?: ApprovalMode;
  initialReasoningEffort?: ReasoningEffort | null;
}

export interface PendingTaskActionRecord {
  operationId: string;
  instruction?: string;
}

export const AGENT_STORAGE_TTL_MS = 24 * 60 * 60 * 1000;

export function selectionStorageKey(origin: string, owner: string | undefined, selectionContext?: string): string {
  return JSON.stringify([
    'dontskb:personal-agent-selected:v1',
    origin,
    owner,
    ...(selectionContext ? [selectionContext] : []),
  ]);
}

export function pendingCreateStorageKey(selectionKey: string): string {
  return `${selectionKey}:create`;
}

export function queueActionStorageKey(origin: string, owner: string | undefined, taskId: string): string {
  return JSON.stringify(['dontskb:agent-queue-action:v1', origin, owner, taskId]);
}

export function taskActionStorageKey(
  origin: string,
  owner: string | undefined,
  taskId: string,
  kind: 'resume' | 'edit',
  goalRevision: number,
): string {
  return JSON.stringify(['dontskb:agent-action:v1', origin, owner, taskId, kind, goalRevision]);
}

export function forkStorageKey(
  origin: string,
  owner: string | undefined,
  conversationId: string,
  anchor: BackendComponents['schemas']['AgentConversationForkAnchor'],
): string {
  return JSON.stringify([
    'dontskb:agent-fork:v1',
    origin,
    owner,
    conversationId,
    anchor.kind,
    anchor.id,
    anchor.goalRevision,
  ]);
}

export function readStoredSelection(selectionKey: string): string | null {
  try {
    return localStorage.getItem(selectionKey);
  } catch {
    return null;
  }
}

export function writeStoredSelection(selectionKey: string, id: string | null): void {
  try {
    if (id) localStorage.setItem(selectionKey, id);
    else localStorage.removeItem(selectionKey);
  } catch {
    /* Server task remains durable. */
  }
}

export function readPendingCreate(selectionKey: string): PendingCreateIntent | null {
  try {
    const raw = localStorage.getItem(pendingCreateStorageKey(selectionKey));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && 'operationId' in parsed && typeof parsed.operationId === 'string') {
        return parsed as PendingCreateIntent;
      }
      return { operationId: raw };
    } catch {
      return { operationId: raw };
    }
  } catch {
    return null;
  }
}

export function readQueueAction(key: string): AgentQueueAction | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as AgentQueueAction) : null;
  } catch {
    return null;
  }
}

export function readPendingEdit(
  origin: string,
  owner: string | undefined,
  task: { id: string; goalRevision: number },
): string | null {
  try {
    const saved = localStorage.getItem(taskActionStorageKey(origin, owner, task.id, 'edit', task.goalRevision));
    const record = saved ? (JSON.parse(saved) as Partial<PendingTaskActionRecord>) : null;
    return typeof record?.instruction === 'string' ? record.instruction : null;
  } catch {
    return null;
  }
}

/**
 * Prune expired TTL-wrapped keys under a prefix (safe no-op for legacy plain values without `expiresAt`).
 */
export function pruneExpiredScopedKeys(prefix: string, now = Date.now()): void {
  try {
    const stale: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const name = localStorage.key(index);
      if (!name?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(name);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as { expiresAt?: unknown };
        if (typeof parsed?.expiresAt === 'number' && parsed.expiresAt > 0 && now > parsed.expiresAt) {
          stale.push(name);
        }
      } catch {
        /* Leave unrecognized values untouched. */
      }
    }
    for (const key of stale) localStorage.removeItem(key);
  } catch {
    /* Storage pruning is best-effort. */
  }
}
