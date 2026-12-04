import type { ConfirmedExternalWrite } from '../../documents/editing/use-document-editing-session';

export const agentWriteEvent = 'dontskb:personal-agent-write';
export const WRITE_RECOVERY_TTL_MS = 24 * 60 * 60 * 1000;
const WRITE_SLOT_PREFIX = '["dontskb:agent-document-write:v1",';

function key(origin: string, owner: string, document: string) {
  return JSON.stringify(['dontskb:agent-document-write:v1', origin, owner, document]);
}

function isWriteSlotKey(name: string): boolean {
  if (!name.startsWith(WRITE_SLOT_PREFIX)) return false;
  const separator = name.indexOf(']:');
  return separator > WRITE_SLOT_PREFIX.length && separator + 2 < name.length;
}

function parse(raw: string): ConfirmedExternalWrite & { updatedAt: number } {
  const value: unknown = JSON.parse(raw);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('operationId' in value) ||
    typeof value.operationId !== 'string' ||
    !('status' in value) ||
    !['pending', 'applied', 'finished'].includes(String(value.status))
  )
    throw new Error('文章修改核实记录无法读取。');
  return {
    operationId: value.operationId,
    status: value.status as ConfirmedExternalWrite['status'],
    updatedAt: 'updatedAt' in value && typeof value.updatedAt === 'number' ? value.updatedAt : 0,
  };
}

function isExpired(updatedAt: number, now: number): boolean {
  return updatedAt > 0 && now - updatedAt > WRITE_RECOVERY_TTL_MS;
}

/** Remove expired per-operation write slots without touching legacy/unrelated records. */
export function pruneExpiredAgentWrites(now = Date.now()): void {
  try {
    const expiredKeys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const item = localStorage.key(index);
      if (!item || !isWriteSlotKey(item)) continue;
      const raw = localStorage.getItem(item);
      if (!raw) continue;
      try {
        const entry = parse(raw);
        if (isExpired(entry.updatedAt, now)) {
          expiredKeys.push(item);
        }
      } catch {
        /* Preserve unreadable records instead of deleting unknown formats. */
      }
    }
    for (const expired of expiredKeys) {
      localStorage.removeItem(expired);
    }
  } catch {
    /* Storage pruning is best-effort. */
  }
}

export function readAgentWrite(origin: string, owner: string, document: string): ConfirmedExternalWrite | null {
  const prefix = key(origin, owner, document);
  const now = Date.now();
  const entries = new Map<string, ReturnType<typeof parse>>();
  const expiredKeys: string[] = [];
  for (let index = 0; index < localStorage.length; index++) {
    const item = localStorage.key(index);
    if (!item?.startsWith(prefix + ':')) continue;
    const raw = localStorage.getItem(item);
    if (raw) {
      const entry = parse(raw);
      if (isExpired(entry.updatedAt, now)) {
        expiredKeys.push(item);
        continue;
      }
      entries.set(entry.operationId, entry);
    }
  }
  for (const expired of expiredKeys) {
    try {
      localStorage.removeItem(expired);
    } catch {
      /* Ignore storage removal error during read. */
    }
  }
  const rows = [...entries.values()].sort(
    (a, b) => b.updatedAt - a.updatedAt || a.operationId.localeCompare(b.operationId),
  );
  const row = rows.find(item => item.status === 'pending') ?? rows.find(item => item.status === 'applied') ?? rows[0];
  return row ? { operationId: row.operationId, status: row.status } : null;
}

export function publishAgentWrite(origin: string, owner: string, document: string, write: ConfirmedExternalWrite) {
  const now = Date.now();
  pruneExpiredAgentWrites(now);
  // Each proposal owns a separate storage key, so simultaneous tabs never overwrite another operation.
  const slot = key(origin, owner, document) + ':' + write.operationId;
  const saved = localStorage.getItem(slot);
  if (saved) {
    const existing = parse(saved);
    if (!isExpired(existing.updatedAt, now) && existing.status === 'applied' && write.status !== 'applied') return;
  }
  localStorage.setItem(slot, JSON.stringify({ ...write, updatedAt: now }));
  window.dispatchEvent(new Event(agentWriteEvent));
}
