import type { BackendComponents } from '@dontskb/api-client';
import type { PersonalAgentApi } from '../personal-agent-api';

export { formatExecutionDurationMs as formatExecutionDuration } from '../../../ui/format-utils';

const apiIds = new WeakMap<object, number>();
let nextApiId = 1;

export function executionApiKey(api?: ExecutionApi): number {
  if (!api) return 0;
  let id = apiIds.get(api);
  if (!id) {
    id = nextApiId++;
    apiIds.set(api, id);
  }
  return id;
}

export type ExecutionItem = BackendComponents['schemas']['AgentExecutionItem'];
export type ExecutionApi = Pick<PersonalAgentApi, 'executionItems' | 'executionItem'> &
  Partial<Pick<PersonalAgentApi, 'messagePage'>>;

export const executionStatusLabels: Record<ExecutionItem['status'], string> = {
  running: '执行中',
  waiting_confirmation: '待确认',
  completed: '',
  failed: '失败',
  needs_correction: '需修正',
  rejected: '已拒绝',
  interrupted: '已中断',
  unknown: '结果待核实',
  final_candidate: '',
};

export const BATCHABLE_READ_TOOLS = new Set([
  'read_doc',
  'read_file',
  'search',
  'read_ref',
  'web_search',
  'web_fetch',
  'mcp_discover',
]);

export type ExecutionTimelineEntry =
  | { kind: 'single'; id: string; item: ExecutionItem }
  | { kind: 'batch'; id: string; toolName: string; items: ExecutionItem[]; totalDurationMillis: number };

export function isBatchableReadTool(item: ExecutionItem): boolean {
  if (item.kind !== 'tool' || item.status !== 'completed') return false;
  if (typeof item.batchable === 'boolean') return item.batchable;
  return BATCHABLE_READ_TOOLS.has(item.name);
}

/** Merge 2+ consecutive completed read-only calls of the exact same tool name into one collapsible batch. */
export function groupExecutionItems(items: readonly ExecutionItem[]): ExecutionTimelineEntry[] {
  const entries: ExecutionTimelineEntry[] = [];
  let index = 0;
  while (index < items.length) {
    const current = items[index]!;
    if (isBatchableReadTool(current)) {
      let end = index + 1;
      while (end < items.length && isBatchableReadTool(items[end]!) && items[end]!.name === current.name) {
        end++;
      }
      if (end - index >= 2) {
        const run = items.slice(index, end);
        const totalDurationMillis = run.reduce(
          (sum, entry) => sum + (entry.durationMillis > 0 ? entry.durationMillis : 0),
          0,
        );
        entries.push({
          kind: 'batch',
          id: `batch:${current.id}:${run.at(-1)!.id}`,
          toolName: current.name,
          items: run,
          totalDurationMillis,
        });
        index = end;
        continue;
      }
    }
    entries.push({ kind: 'single', id: current.id, item: current });
    index++;
  }
  return entries;
}

export function isExecutionFailure(status: ExecutionItem['status']) {
  return status === 'failed' || status === 'needs_correction' || status === 'rejected';
}
