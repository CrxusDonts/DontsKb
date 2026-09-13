import type { components } from '@dontskb/api-client';
import type { AgentEvent } from './agent-types';

const terminal = new Set(['completed', 'success', 'failed', 'cancelled']);
/** Snapshot and retained streaming events overlap; a stale start must not reopen a finished span. */
export function executionSteps(
  run: components['schemas']['AgentRunDto'],
  events: AgentEvent[],
): Record<string, unknown>[] {
  const steps = new Map<string, Record<string, unknown>>();
  const entries: Record<string, unknown>[] = [
    ...(run.timeline ?? []),
    ...events
      .filter(event => event.runId === run.id && ['tool_status', 'model_status'].includes(event.type))
      .sort((a, b) => a.sequence - b.sequence)
      .map(event => ({ ...event.payload, type: event.type })),
  ];
  entries.forEach((step, index) => {
    const key = typeof step.spanId === 'string' ? step.spanId : `unlinked-${index}`;
    const previous = steps.get(key);
    steps.set(
      key,
      previous && terminal.has(String(previous.status)) && !terminal.has(String(step.status))
        ? { ...step, ...previous }
        : { ...previous, ...step },
    );
  });
  return [...steps.values()];
}
