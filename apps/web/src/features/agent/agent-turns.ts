/** Associate visible run results with their own turn; unloaded history stays paginated. */
export function runMessageAnchor(
  runId: string,
  messages: readonly { id: string; runId: string; role: string }[],
  live: Readonly<Record<string, string>>,
): string | null {
  const turn = messages.filter(message => message.runId === runId);
  const assistant = [...turn].reverse().find(message => message.role === 'assistant');
  if (assistant) return assistant.id;
  if (Object.hasOwn(live, runId)) return `live-${runId}`;
  return turn.at(-1)?.id ?? null;
}

export const agentStatusLabels: Record<string, string> = {
  queued: '等待上一条请求完成',
  running: '正在执行',
  waiting_confirmation: '修改尚未应用，等待确认',
  completed: '已完成',
  failed: '执行失败',
  cancelled: '已停止',
  interrupted: '运行已中断',
  pending: '尚未应用',
  executing: '正在应用',
  applied: '已应用',
  rejected: '已拒绝',
  conflict: '文章已变化，请重新生成预览',
  expired: '提案已过期，请重新生成',
};
