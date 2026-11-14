import { applyPatch } from 'diff';
import { expect, it } from 'vitest';
import { proposalDiff } from '../../../../src/features/personal-agent/proposals/proposal-diff';

it('compares the actual title and body, preserves Unicode and newline changes, and round trips the immutable candidate', () => {
  const before = '# 原标题\n\n保留中文😀\n旧段落\n';
  const after = '# 新标题\n\n保留中文😀\n新段落';
  const patch = proposalDiff(before, after);
  expect(patch).toBeDefined();
  expect(applyPatch(before, patch!)).toBe(after);
  expect(patch!.hunks.flatMap(h => h.lines)).toContain('-旧段落');
  expect(patch!.hunks.flatMap(h => h.lines)).toContain('+新段落');
});
it('reports no text changes separately and declines oversized comparisons without truncating either input', () => {
  expect(proposalDiff('原文', '原文')?.hunks).toHaveLength(0);
  const large = '正文'.repeat(100001);
  expect(proposalDiff(large, '候选')).toBeUndefined();
  expect(large).toHaveLength(200002);
});
