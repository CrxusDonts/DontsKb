import type { BackendComponents } from '@dontskb/api-client';

type Output = BackendComponents['schemas']['AgentWorkspaceOutput'];

type Delivery = BackendComponents['schemas']['AgentDeliveryItem'];

export function outputDelivery(taskId: string, output: Output, deliveries: Delivery[]) {
  const matches = deliveries.filter(
    ({ kind, ref }) =>
      kind === 'output' &&
      ref?.refType === 'output' &&
      ref.sourceTaskId === taskId &&
      ref.outputId === output.id &&
      ref.version === output.version &&
      (!ref.sha256 || ref.sha256 === output.sha256),
  );
  return (
    matches.find(item => item.required && item.status === 'delivered') ??
    matches.find(item => item.status === 'delivered') ??
    matches[0]
  );
}

/** A workspace path is versioned within a single task and goal revision. */
export function mergeWorkspaceOutputs(previous: Output[], incoming: Output[]): Output[] {
  if (!previous.length) return incoming;
  if (!incoming.length || incoming === previous) return previous;

  const latest = new Map(previous.map(output => [output.relativePath, output]));
  for (const output of incoming) {
    const existing = latest.get(output.relativePath);
    if (!existing || output.version > existing.version) {
      latest.set(output.relativePath, output);
    } else if (output.version === existing.version) {
      const time = Date.parse(output.updatedAt) - Date.parse(existing.updatedAt);
      // Publishing an auto-scanned asset explicitly can update metadata without changing its bytes.
      if (time > 0 || (time === 0 && existing.sourceKind === 'auto_scan' && output.sourceKind === 'explicit')) {
        latest.set(output.relativePath, output);
      }
    }
  }
  const merged = [...latest.values()];
  return merged.length === previous.length && merged.every((output, index) => output === previous[index])
    ? previous
    : merged;
}
