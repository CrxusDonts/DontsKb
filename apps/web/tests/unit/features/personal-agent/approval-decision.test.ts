import { describe, expect, it } from 'vitest';
import { decisionRecord } from '../../../../src/features/personal-agent/approval/approval-decision';

describe('immutable approval decision recovery', () => {
  it('keeps the original digest, action and operation after a lost response', () => {
    const record = decisionRecord(null, 'confirm', 'a'.repeat(64));
    expect(decisionRecord(JSON.stringify(record), 'confirm', record.digest)).toEqual(record);
    expect(() => decisionRecord(JSON.stringify(record), 'reject', record.digest)).toThrow();
    expect(() => decisionRecord(JSON.stringify(record), 'confirm', 'b'.repeat(64))).toThrow();
  });
  it('does not overwrite malformed durable records', () => {
    expect(() => decisionRecord('{broken', 'confirm', 'a'.repeat(64))).toThrow();
  });
});
