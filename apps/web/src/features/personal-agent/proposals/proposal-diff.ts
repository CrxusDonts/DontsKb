import { structuredPatch } from 'diff';

/** Diff is a bounded reading projection; immutable native candidates remain authoritative. */
export function proposalDiff(before: string, after: string) {
  if (before.length + after.length > 200000) return undefined;
  return structuredPatch('修改前', '修改后', before, after, undefined, undefined, {
    context: 3,
    maxEditLength: 5000,
    timeout: 80,
  });
}
