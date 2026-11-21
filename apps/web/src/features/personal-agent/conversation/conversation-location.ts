export interface AgentSearch {
  c?: string;
  task?: string;
  proposal?: string;
  captureId?: string;
  docId?: string;
}
export interface ConversationFocusTarget {
  conversationId: string;
  taskId: string;
  proposalId?: string | undefined;
  requestKey: string;
}
export function agentSearch(search: Record<string, unknown>): AgentSearch {
  const token = (value: unknown) =>
    typeof value === 'string' && value.trim() && value.length <= 128 ? value.trim() : undefined;
  const c = token(search.c),
    task = token(search.task),
    proposal = token(search.proposal),
    captureId = token(search.captureId),
    docId = token(search.docId);
  if (c) return { c, ...(task ? { task, ...(proposal ? { proposal } : {}) } : {}) };
  return {
    ...(captureId ? { captureId } : {}),
    ...(docId ? { docId } : {}),
  };
}
