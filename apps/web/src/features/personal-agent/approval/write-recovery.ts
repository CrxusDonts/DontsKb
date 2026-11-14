import type { ConfirmedExternalWrite } from '../../documents/editing/use-document-editing-session';
export const agentWriteEvent = 'dontskb:personal-agent-write';
function key(origin: string, owner: string, document: string) {
  return JSON.stringify(['dontskb:agent-document-write:v1', origin, owner, document]);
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
export function readAgentWrite(origin: string, owner: string, document: string): ConfirmedExternalWrite | null {
  const prefix = key(origin, owner, document);
  const entries = new Map<string, ReturnType<typeof parse>>();
  const legacy = localStorage.getItem(prefix);
  if (legacy) {
    const entry = parse(legacy);
    entries.set(entry.operationId, entry);
  }
  for (let index = 0; index < localStorage.length; index++) {
    const item = localStorage.key(index);
    if (!item?.startsWith(prefix + ':')) continue;
    const raw = localStorage.getItem(item);
    if (raw) {
      const entry = parse(raw);
      entries.set(entry.operationId, entry);
    }
  }
  const rows = [...entries.values()].sort(
    (a, b) => b.updatedAt - a.updatedAt || a.operationId.localeCompare(b.operationId),
  );
  const row = rows.find(item => item.status === 'pending') ?? rows.find(item => item.status === 'applied') ?? rows[0];
  return row ? { operationId: row.operationId, status: row.status } : null;
}
export function publishAgentWrite(origin: string, owner: string, document: string, write: ConfirmedExternalWrite) {
  // Each proposal owns a separate storage key, so simultaneous tabs never overwrite another operation.
  const slot = key(origin, owner, document) + ':' + write.operationId;
  const saved = localStorage.getItem(slot);
  if (saved && parse(saved).status === 'applied' && write.status !== 'applied') return;
  localStorage.setItem(slot, JSON.stringify({ ...write, updatedAt: Date.now() }));
  window.dispatchEvent(new Event(agentWriteEvent));
}
