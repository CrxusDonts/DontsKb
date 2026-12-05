import { describe, expect, it } from 'vitest';

import {
  asRecord,
  clamp,
  formatCompactDurationMs,
  formatCompactTokenCount,
  formatContextWindowTokens,
  formatDelegatedDurationMs,
  formatExecutionDurationMs,
  formatRawJson,
  formatStepDurationMs,
  isRecord,
  truncateCodePoints,
  truncateText,
} from '../../../src/ui/format-utils';

describe('format-utils', () => {
  it('clamps numbers within bounds', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(42, 0, 10)).toBe(10);
  });

  it('guards plain records cleanly', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([1, 2])).toBe(false);
    expect(asRecord({ ok: true })).toEqual({ ok: true });
    expect(asRecord('nope')).toBeNull();
  });

  it('truncates UTF-16 strings and Unicode code points', () => {
    expect(truncateText('abcdef', 4)).toBe('abc…');
    expect(truncateText('abc', 4)).toBe('abc');
    expect(truncateCodePoints('你好世界测试', 4)).toBe('你好世界…');
  });

  it('formats JSON strings and values safely', () => {
    expect(formatRawJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(formatRawJson('not json')).toBe('not json');
    expect(formatRawJson({ a: 2 })).toBe('{\n  "a": 2\n}');
  });

  it('formats tokens and durations consistently', () => {
    expect(formatCompactTokenCount(420)).toBe('420');
    expect(formatCompactTokenCount(12_400)).toBe('12k');
    expect(formatCompactTokenCount(1_500)).toBe('1.5k');
    expect(formatCompactTokenCount(1_000_000)).toBe('1M');
    expect(formatContextWindowTokens(128_000)).toBe('128k');
    expect(formatContextWindowTokens(1_000_000)).toBe('1M');

    expect(formatExecutionDurationMs(0)).toBeNull();
    expect(formatExecutionDurationMs(42)).toBe('42ms');
    expect(formatExecutionDurationMs(1250)).toBe('1.3s');
    expect(formatStepDurationMs(0)).toBe('0ms');
    expect(formatDelegatedDurationMs(620_000)).toBe('10m 20s');
    expect(formatCompactDurationMs(605_000)).toBe('10m 5s');
  });
});
