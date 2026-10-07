import type { AgentProposal, AgentState, AgentTask } from '../domain/agent-state';

export type AgentTaskBoundaryDecision =
  | { kind: 'complete'; status: 'completed' | 'waiting_confirmation' }
  | { kind: 'repair'; feedback: string };

export function projectAgentTaskProposalStatus(state: AgentState, runId: string) {
  const run = state.runs.find(item => item.id === runId);
  const task = run && state.tasks.find(item => item.id === run.taskId);
  if (!run || !task) return;
  // Only the latest run may change the shared task; settlement of an old run
  // must not overwrite a continuation currently doing work.
  if (task.runId !== run.id) return;
  const previous = task.status;
  if (run.status === 'cancelled') task.status = 'cancelled';
  else if (run.status === 'interrupted' || run.status === 'failed') task.status = 'blocked';
  else if (run.status === 'completed' || run.status === 'waiting_confirmation') {
    const runIds = new Set(state.runs.filter(item => item.taskId === task.id).map(item => item.id));
    const decision = checkAgentTaskBoundary({
      task,
      messages: [],
      hasFinalDelivery: task.check?.goalRevision === task.goalRevision && task.check.hasFinalDelivery === true,
      proposalFacts: state.proposals
        .filter(item => runIds.has(item.runId))
        .map(item => ({
          id: item.id,
          status: item.status,
          hasReceipt: item.receipt !== undefined,
        })),
    });
    task.status = decision.kind === 'complete' ? decision.status : 'blocked';
  }
  if (task.status !== previous) task.updatedAt = new Date().toISOString();
}

export function finalAssistantText(messages: readonly unknown[]) {
  const message = messages.at(-1);
  if (
    !message ||
    typeof message !== 'object' ||
    !('role' in message) ||
    message.role !== 'assistant' ||
    !('content' in message) ||
    !Array.isArray(message.content)
  )
    return '';
  return message.content
    .flatMap(part =>
      part &&
      typeof part === 'object' &&
      'type' in part &&
      part.type === 'text' &&
      'text' in part &&
      typeof part.text === 'string'
        ? [part.text.trim()]
        : [],
    )
    .filter(Boolean)
    .join('\n');
}

export function checkAgentTaskBoundary(input: {
  task: AgentTask;
  hasFinalDelivery?: boolean;
  messages: readonly unknown[];
  proposalFacts: readonly { id: string; status: AgentProposal['status']; hasReceipt: boolean }[];
}): AgentTaskBoundaryDecision {
  const hasFinalDelivery = input.hasFinalDelivery ?? Boolean(finalAssistantText(input.messages));
  const result = input.task.result;
  let resultComplete = false;
  if (result?.goalRevision === input.task.goalRevision) {
    if (result.unmetCriteria.length)
      return { kind: 'repair', feedback: `请继续处理尚未满足的验收项：${result.unmetCriteria.join('；')}` };
    const classified = new Set(result.satisfiedCriteria);
    const missing = input.task.criteria.filter(criterion => !classified.has(criterion));
    resultComplete = !missing.length;
    if (missing.length) return { kind: 'repair', feedback: `请核对并提交这些尚未分类的验收项：${missing.join('；')}` };
  }
  const requiredProposals = result?.proposalIds ?? [];
  const facts = new Map(input.proposalFacts.map(item => [item.id, item]));
  if (requiredProposals.some(id => !facts.has(id)))
    return { kind: 'repair', feedback: '任务结果引用了不属于当前任务的建议稿；请重新核对实际建议稿并提交结果。' };
  const pending = requiredProposals.filter(id => ['pending', 'executing'].includes(facts.get(id)!.status));
  const invalid = requiredProposals.filter(id => ['conflict', 'expired'].includes(facts.get(id)!.status));
  if (invalid.length)
    return { kind: 'repair', feedback: '部分建议稿已冲突或过期；请重新读取当前内容并生成可确认的新建议稿。' };
  // Waiting is an intermediate handoff; only completed delivery requires final text.
  if (pending.length)
    return resultComplete && requiredProposals.length > 0
      ? { kind: 'complete', status: 'waiting_confirmation' }
      : { kind: 'repair', feedback: '建议稿已生成；请先按当前目标版本提交完整验收结果，再进入待确认状态。' };
  if (input.task.delivery === 'applied_change')
    return resultComplete &&
      hasFinalDelivery &&
      requiredProposals.length > 0 &&
      requiredProposals.every(id => {
        const fact = facts.get(id)!;
        return fact.status === 'applied' && fact.hasReceipt;
      })
      ? { kind: 'complete', status: 'completed' }
      : { kind: 'repair', feedback: '正式修改尚无权威写入回执；请核对建议稿确认结果，不能把模型自报当成已保存。' };
  if (
    input.task.delivery === 'proposal' &&
    (!requiredProposals.length ||
      !requiredProposals.every(id => ['pending', 'executing', 'applied', 'rejected'].includes(facts.get(id)!.status)))
  )
    return { kind: 'repair', feedback: '任务要求交付建议稿；请提交至少一份属于当前任务且状态有效的建议稿。' };
  if (resultComplete && hasFinalDelivery) return { kind: 'complete', status: 'completed' };
  if (
    !input.task.structured &&
    !input.task.progress.length &&
    input.task.delivery === 'answer' &&
    !result &&
    hasFinalDelivery
  )
    return { kind: 'complete', status: 'completed' };
  return {
    kind: 'repair',
    feedback: '请继续完成当前任务：更新进展，覆盖全部验收项，提交任务结果，并给出最终交付内容。',
  };
}
