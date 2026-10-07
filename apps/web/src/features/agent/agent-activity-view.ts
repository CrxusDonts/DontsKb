import { executionSteps } from './agent-execution-steps';
import type { AgentEvent, AgentSnapshot } from './agent-types';

export function activityGroups(run: AgentSnapshot['runs'][number], events: AgentEvent[]) {
  const groups = new Map<
    string,
    { id: string; commentary: string; truncated: boolean; steps: Record<string, unknown>[] }
  >();
  let current = 'unlinked';
  for (const step of executionSteps(run, events)) {
    const turn = typeof step.turnIndex === 'number' ? step.turnIndex : step.modelCallIndex;
    const key = typeof turn === 'number' ? `turn-${turn}` : current;
    if (step.type === 'model_status') current = key;
    const group = groups.get(key) ?? { id: key, commentary: '', truncated: false, steps: [] };
    if (step.type === 'model_status' && typeof step.commentary === 'string') {
      group.commentary = step.commentary;
      group.truncated = step.commentaryTruncated === true;
    } else if (step.type !== 'model_status') group.steps.push(step);
    groups.set(key, group);
  }
  return [...groups.values()].filter(group => group.steps.length || group.commentary);
}

export function responseIsCommentary(run: AgentSnapshot['runs'][number], events: AgentEvent[], text: string) {
  const latest = executionSteps(run, events)
    .filter(step => step.type === 'model_status')
    .at(-1);
  return (
    typeof latest?.commentary === 'string' &&
    !!latest.commentary &&
    (text === latest.commentary || (latest.commentaryTruncated === true && text.startsWith(latest.commentary)))
  );
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
/** Only bounded, public business summaries become labels; IDs and raw payloads stay in technical details. */
export function toolDescription(step: Record<string, unknown>) {
  const input = record(step.inputSummary);
  const result = record(step.resultSummary);
  const target = [input.query, input.title, input.url, result.title].find(
    value => typeof value === 'string' && value.trim(),
  );
  const count =
    typeof result.itemCount === 'number'
      ? result.itemCount
      : Array.isArray(result.items)
        ? result.items.length
        : undefined;
  const edits = typeof result.editCount === 'number' ? result.editCount : undefined;
  const summary =
    typeof result.summary === 'string'
      ? result.summary
      : count !== undefined
        ? `找到 ${count} 项结果`
        : edits !== undefined
          ? `生成 ${edits} 处修改建议`
          : typeof result.blockCount === 'number'
            ? `已读取 ${result.blockCount} 个内容块`
            : typeof result.totalBlocks === 'number'
              ? `共 ${result.totalBlocks} 个内容块`
              : typeof result.status === 'string' && result.status === 'pending'
                ? '修改建议待确认'
                : '';
  return { target: typeof target === 'string' ? target.slice(0, 240) : '', result: summary };
}

export function toolResultDetails(step: Record<string, unknown>) {
  const result = record(step.resultSummary);
  return {
    excerpt: typeof result.excerpt === 'string' ? result.excerpt.slice(0, 1200) : '',
    items: (Array.isArray(result.items) ? result.items.slice(0, 5) : [])
      .map(value => {
        const item = record(value);
        return {
          title: typeof item.title === 'string' ? item.title.slice(0, 240) : '',
          excerpt: typeof item.excerpt === 'string' ? item.excerpt.slice(0, 300) : '',
        };
      })
      .filter(item => item.title || item.excerpt),
    partial: result.truncated === true || result.itemsTruncated === true || result.hasMore === true,
  };
}
