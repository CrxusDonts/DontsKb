import type { AgentDraft, SendOptions } from '../composer/agent-draft-storage';
import type { SendFailureActionHint } from './operation-outcome';

export const REOPENED_UNCONFIRMED_REASON = '页面刷新前未收到确认，可重试核实';

export interface PendingMessage {
  operationId: string;
  content: string;
  options?: SendOptions | undefined;
  draft?: AgentDraft | undefined;
  status: 'sending' | 'unconfirmed' | 'rejected' | 'accepted';
  createdAt: string;
  errorReason?: string | undefined;
  errorCode?: string | undefined;
  actionHint?: SendFailureActionHint | undefined;
}

const prefix = 'dontskb:personal-agent-pending-message:v1:';
function key(scope: string, operationId: string) {
  return prefix + JSON.stringify([scope, operationId]);
}
export function readPendingMessages(scope: string): PendingMessage[] {
  const entries: PendingMessage[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(prefix)) continue;
      try {
        const parsed = JSON.parse(name.slice(prefix.length)) as unknown;
        if (!Array.isArray(parsed) || parsed[0] !== scope || typeof parsed[1] !== 'string') continue;
        const item: unknown = JSON.parse(localStorage.getItem(name) ?? 'null');
        if (
          typeof item !== 'object' ||
          item === null ||
          !('operationId' in item) ||
          item.operationId !== parsed[1] ||
          !('content' in item) ||
          typeof item.content !== 'string' ||
          !('createdAt' in item) ||
          typeof item.createdAt !== 'string' ||
          !('status' in item) ||
          !['sending', 'unconfirmed', 'rejected', 'accepted'].includes(String(item.status))
        )
          continue;
        const pending = item as PendingMessage;
        entries.push(
          pending.status === 'sending'
            ? {
                ...pending,
                status: 'unconfirmed',
                errorReason: pending.errorReason ?? REOPENED_UNCONFIRMED_REASON,
              }
            : pending,
        );
      } catch {
        /* A damaged record must not hide other pending messages. */
      }
    }
  } catch {
    /* Preserve unreadable records instead of removing them. */
  }
  return entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
export function writePendingMessage(scope: string, entry: PendingMessage): void {
  localStorage.setItem(key(scope, entry.operationId), JSON.stringify(entry));
}
export function removePendingMessage(scope: string, operationId: string): void {
  localStorage.removeItem(key(scope, operationId));
}
function asStoredSending(entry: PendingMessage): PendingMessage {
  const { errorReason, ...rest } = entry;
  return errorReason === REOPENED_UNCONFIRMED_REASON ? { ...rest, status: 'sending' } : { ...entry, status: 'sending' };
}

export function replacePendingMessage(scope: string, before: PendingMessage, after: PendingMessage): boolean {
  const storageKey = key(scope, before.operationId);
  const current = localStorage.getItem(storageKey);
  if (
    current !== JSON.stringify(before) &&
    !(
      before.status === 'unconfirmed' &&
      (current === JSON.stringify({ ...before, status: 'sending' }) ||
        current === JSON.stringify(asStoredSending(before)))
    )
  ) {
    return false;
  }
  localStorage.setItem(storageKey, JSON.stringify(after));
  return true;
}
export function movePendingMessage(fromScope: string, toScope: string, entry: PendingMessage): boolean {
  const sourceKey = key(fromScope, entry.operationId);
  const targetKey = key(toScope, entry.operationId);
  const expected = JSON.stringify(entry);
  const target = localStorage.getItem(targetKey);
  if (localStorage.getItem(sourceKey) !== expected || (target !== null && target !== expected)) return false;
  if (target === null) localStorage.setItem(targetKey, expected);
  if (localStorage.getItem(targetKey) !== expected || localStorage.getItem(sourceKey) !== expected) return false;
  localStorage.removeItem(sourceKey);
  return true;
}
export function pendingStorageScope(name: string): string | null {
  if (!name.startsWith(prefix)) return null;
  try {
    const value: unknown = JSON.parse(name.slice(prefix.length));
    return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : null;
  } catch {
    return null;
  }
}

const requestPrefix = 'dontskb:personal-agent-frozen-request:v1:';
export function readFrozenRequest(scope: string, operationId: string): unknown {
  const raw = localStorage.getItem(requestPrefix + JSON.stringify([scope, operationId]));
  return raw === null ? null : JSON.parse(raw);
}
export function writeFrozenRequest(scope: string, operationId: string, body: unknown): void {
  localStorage.setItem(requestPrefix + JSON.stringify([scope, operationId]), JSON.stringify(body));
}
export function clearFrozenRequest(scope: string, operationId: string): void {
  localStorage.removeItem(requestPrefix + JSON.stringify([scope, operationId]));
}
