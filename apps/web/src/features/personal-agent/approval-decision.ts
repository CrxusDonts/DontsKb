export interface ApprovalDecision {
  operationId: string;
  action: 'confirm' | 'reject';
  digest: string;
}
export function decisionRecord(
  saved: string | null,
  action: ApprovalDecision['action'],
  digest: string,
): ApprovalDecision {
  if (!saved) return { operationId: crypto.randomUUID(), action, digest };
  const value: unknown = JSON.parse(saved);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('operationId' in value) ||
    typeof value.operationId !== 'string' ||
    !/^[0-9a-f-]{36}$/i.test(value.operationId) ||
    !('action' in value) ||
    value.action !== action ||
    !('digest' in value) ||
    value.digest !== digest
  )
    throw new Error('上次审批尚未核实，请先核实原操作。');
  return { operationId: value.operationId, action, digest };
}
