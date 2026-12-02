export interface AgentSearch {
  c?: string;
  view?: 'new' | 'schedules' | 'runs';
  schedule?: string;
  page?: number;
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
  if (search.view === 'schedules' || search.view === 'runs') {
    const page = Number(search.page);
    const schedule = search.view === 'runs' ? token(search.schedule) : undefined;
    return {
      view: search.view,
      ...(schedule ? { schedule } : {}),
      ...(Number.isSafeInteger(page) && page > 1 ? { page } : {}),
    };
  }
  return {
    ...(search.view === 'new' ? { view: 'new' } : {}),
    ...(captureId ? { captureId } : {}),
    ...(docId ? { docId } : {}),
  };
}
