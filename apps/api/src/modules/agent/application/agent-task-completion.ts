import type { AgentProposal, AgentState, AgentTask } from '../domain/agent-state';

export type AgentTaskBoundaryDecision =
  | { kind: 'complete'; status: 'completed' | 'waiting_confirmation' | 'waiting_input' | 'blocked' }
  | { kind: 'repair'; feedback: string };

export function projectAgentTaskProposalStatus(state: AgentState, runId: string) {
  const run = state.runs.find(item => item.id === runId);
  const task = run && state.tasks.find(item => item.id === run.taskId);
  if (!run || !task) return;
  // Only the latest run may change the shared task; settlement of an old run
  // must not overwrite a continuation currently doing work.
  if (task.runId !== run.id) return;
  const previous = task.status;
  // Final validation already exhausted its bounded repairs. Settlement has no tool transcript
  // and must not reconstruct a satisfied result from the model's self-report alone.
  if (
    task.status === 'blocked' &&
    task.check?.goalRevision === task.goalRevision &&
    task.check.status === 'incomplete' &&
    ['completed', 'waiting_confirmation'].includes(run.status)
  )
    return;
  if (task.question && task.status === 'waiting_input' && !['failed', 'cancelled', 'interrupted'].includes(run.status))
    return;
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

function textContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value
    .flatMap(part =>
      part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string' ? [part.text] : [],
    )
    .join('');
}
/** Read only authoritative successful tool replies. User content and model claims never create evidence. */
function missingDeliveredCitations(messages: readonly unknown[], finalText: string, turnPrompt?: string) {
  let start: number | undefined;
  if (turnPrompt) {
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (
        message &&
        typeof message === 'object' &&
        'role' in message &&
        message.role === 'user' &&
        'content' in message &&
        textContent(message.content) === turnPrompt
      ) {
        start = index;
        break;
      }
    }
  }
  // Compaction may omit the input from model context. Never fall back to historical
  // tool replies or silently treat the current turn as having no evidence.
  if (start === undefined) return undefined;
  const documents = new Map<string, { title: string; urls: Set<string> }>();
  for (const message of messages.slice(start)) {
    if (
      !message ||
      typeof message !== 'object' ||
      !('role' in message) ||
      message.role !== 'toolResult' ||
      !('toolName' in message) ||
      message.toolName !== 'cite_document_block' ||
      !('isError' in message) ||
      message.isError !== false ||
      !('content' in message)
    )
      continue;
    const parts = Array.isArray(message.content) ? message.content : [];
    for (const part of parts) {
      if (!part || typeof part !== 'object' || part.type !== 'text' || typeof part.text !== 'string') continue;
      let result: unknown;
      try {
        result = JSON.parse(part.text);
      } catch {
        continue;
      }
      if (!result || typeof result !== 'object' || !('sources' in result) || !Array.isArray(result.sources)) continue;
      for (const source of result.sources) {
        if (
          !source ||
          typeof source !== 'object' ||
          typeof source.documentId !== 'string' ||
          typeof source.url !== 'string' ||
          source.url.length > 2048 ||
          !source.url.startsWith(`/documents/${encodeURIComponent(source.documentId)}?block=`)
        )
          continue;
        const document = documents.get(source.documentId) ?? {
          title: typeof source.title === 'string' ? source.title.replace(/\s+/g, ' ').slice(0, 120) : '引用文章',
          urls: new Set<string>(),
        };
        document.urls.add(source.url);
        documents.set(source.documentId, document);
      }
    }
  }
  return [...documents.values()].filter(document => ![...document.urls].some(url => finalText.includes(url)));
}

export function checkAgentTaskBoundary(input: {
  task: AgentTask;
  hasFinalDelivery?: boolean;
  messages: readonly unknown[];
  requireCitations?: boolean;
  citationTurnPrompt?: string;
  proposalFacts: readonly { id: string; status: AgentProposal['status']; hasReceipt: boolean }[];
}): AgentTaskBoundaryDecision {
  if (input.task.status === 'waiting_input' && input.task.question)
    return { kind: 'complete', status: 'waiting_input' };
  if (input.task.check?.blocker) return { kind: 'complete', status: 'blocked' };
  const finalText = finalAssistantText(input.messages);
  const hasFinalDelivery = input.hasFinalDelivery ?? Boolean(finalText);
  if (input.requireCitations) {
    const missing = missingDeliveredCitations(input.messages, finalText, input.citationTurnPrompt);
    if (missing === undefined)
      return {
        kind: 'repair',
        feedback:
          '无法核实本轮输入边界，当前引用交付尚不可验收。请恢复当前输入之后的原始执行记录再验证回答，不能使用历史工具结果补充本轮引用，也不能把缺失记录视为没有引用。',
      };
    if (missing.length)
      return {
        kind: 'repair',
        feedback: `最终回答遗漏了实际已核验来源的链接。保留原回答中已完成的用户要求、必要事实、具体数值与解释，只补齐缺失来源，不要把回答缩写为验收说明。请在支持对应结论的位置补上每篇来源至少一个工具返回的原始 URL，不要重新读取、不改写 URL，也不要用验收自报代替交付：\n${missing
          .slice(0, 20)
          .map(document => `${JSON.stringify(document.title)}: ${[...document.urls][0]}`)
          .join('\n')}${missing.length > 20 ? `\n另外还有 ${missing.length - 20} 篇已核验来源未引用。` : ''}`,
      };
  }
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
