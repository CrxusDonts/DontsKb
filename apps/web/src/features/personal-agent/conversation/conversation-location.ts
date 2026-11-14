export interface AgentSearch {
  c?: string;
  task?: string;
  proposal?: string;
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
    proposal = token(search.proposal);
  return c ? { c, ...(task ? { task, ...(proposal ? { proposal } : {}) } : {}) } : {};
}
