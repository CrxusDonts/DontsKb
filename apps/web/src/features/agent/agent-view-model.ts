import type { AgentContext, AgentSnapshot } from './agent-types';
export type ResponsePhase = 'generating' | 'checking' | 'repairing';
export interface AgentMessageView {
  key: string;
  id: string;
  role: 'user' | 'assistant';
  text: string;
  contexts: AgentContext[];
  run: AgentSnapshot['runs'][number] | undefined;
  state: 'final' | 'provisional' | 'interrupted' | 'waiting';
  phase: ResponsePhase | undefined;
}
export function agentMessageViews(
  snapshot: AgentSnapshot | null,
  live: Record<string, string>,
  phases: Record<string, ResponsePhase>,
): AgentMessageView[] {
  const rows: AgentMessageView[] = [];
  const appendRun = (run: AgentSnapshot['runs'][number]) => {
    if (rows.some(row => row.role === 'assistant' && row.run?.id === run.id)) return;
    const finals = (snapshot?.messages ?? []).filter(
      message => message.runId === run.id && message.role === 'assistant',
    );
    const last = finals.at(-1);
    rows.push({
      key: `assistant-${run.id}`,
      id: last?.id ?? `live-${run.id}`,
      role: 'assistant',
      text: last?.text ?? live[run.id] ?? '',
      contexts: [],
      run,
      state: last
        ? 'final'
        : ['failed', 'interrupted', 'cancelled'].includes(run.status)
          ? 'interrupted'
          : Object.hasOwn(live, run.id)
            ? 'provisional'
            : 'waiting',
      phase: last ? undefined : phases[run.id],
    });
  };
  for (const message of snapshot?.messages ?? []) {
    const run = snapshot?.runs.find(run => run.id === message.runId);
    if (message.role === 'user') {
      rows.push({
        key: message.id,
        id: message.id,
        role: 'user',
        text: message.text,
        contexts: message.contexts,
        run,
        state: 'final',
        phase: undefined,
      });
      if (run) appendRun(run);
    } else if (run) appendRun(run);
    else
      rows.push({
        key: message.id,
        id: message.id,
        role: 'assistant',
        text: message.text,
        contexts: [],
        run: undefined,
        state: 'final',
        phase: undefined,
      });
  }
  for (const run of snapshot?.runs ?? [])
    if (
      ['queued', 'running', 'waiting_confirmation', 'interrupted', 'failed', 'cancelled'].includes(run.status) ||
      snapshot?.tasks?.some(task => task.runId === run.id && task.status === 'blocked') ||
      Object.hasOwn(live, run.id)
    )
      appendRun(run);
  return rows;
}
export function answerStage(row: AgentMessageView) {
  if (row.state === 'final' || row.run?.status === 'completed') return '';
  if (row.state === 'interrupted') return row.run?.status === 'cancelled' ? '已停止 · 回答未完成' : '回答未完成';
  if (row.phase === 'checking') return '正在核对回答…';
  if (row.phase === 'repairing') return '正在补齐回答…';
  if (row.phase === 'generating') return '正在生成回答…';
  return row.run?.status === 'waiting_confirmation'
    ? '有一项修改等待你确认。'
    : row.run?.status === 'queued'
      ? '等待处理…'
      : '正在处理…';
}
