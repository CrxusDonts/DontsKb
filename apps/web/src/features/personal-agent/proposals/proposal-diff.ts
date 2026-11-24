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

export interface ProposalDiffStats {
  added: number;
  removed: number;
}

/** Count real added and removed lines from a bounded structured diff without truncating. */
export function proposalDiffStats(before: string, after: string): ProposalDiffStats | null {
  const patch = proposalDiff(before, after);
  if (!patch) return null;
  let added = 0;
  let removed = 0;
  for (const hunk of patch.hunks) {
    for (const line of hunk.lines) {
      if (line.startsWith('+')) added++;
      else if (line.startsWith('-')) removed++;
    }
  }
  return { added, removed };
}
