import { expect, it } from 'vitest';
import { inlineChanges } from '../../../../src/features/agent/agent-inline-diff';
it('highlights separate Chinese edits while preserving unchanged text', () => {
  const result = inlineChanges('今天使用旧方案，明天使用旧接口。', '今天使用新方案，明天使用新接口。');
  expect(
    result
      .filter(item => item.kind !== 'added')
      .map(item => item.text)
      .join(''),
  ).toBe('今天使用旧方案，明天使用旧接口。');
  expect(
    result
      .filter(item => item.kind !== 'removed')
      .map(item => item.text)
      .join(''),
  ).toBe('今天使用新方案，明天使用新接口。');
  expect(result.filter(item => item.kind === 'removed').map(item => item.text)).toEqual(['旧', '旧']);
});
it('bounds comparison work on long blocks without losing text or unicode', () => {
  const before = '😀'.repeat(2000) + '旧';
  const after = '😀'.repeat(2000) + '新';
  const result = inlineChanges(before, after);
  expect(
    result
      .filter(item => item.kind !== 'added')
      .map(item => item.text)
      .join(''),
  ).toBe(before);
  expect(
    result
      .filter(item => item.kind !== 'removed')
      .map(item => item.text)
      .join(''),
  ).toBe(after);
});
