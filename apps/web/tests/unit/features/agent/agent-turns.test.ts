import { describe, expect, it } from 'vitest';
import { runMessageAnchor } from '../../../../src/features/agent/agent-turns';
describe('conversation turn placement', () => {
  it('keeps each run with its last assistant response instead of the end of the conversation', () => {
    const messages = [
      { id: 'u1', runId: 'r1', role: 'user' },
      { id: 'a1', runId: 'r1', role: 'assistant' },
      { id: 'u2', runId: 'r2', role: 'user' },
    ];
    expect(runMessageAnchor('r1', messages, {})).toBe('a1');
    expect(runMessageAnchor('r2', messages, {})).toBe('u2');
  });
  it('anchors a streaming run to its live response, including an empty stream', () => {
    expect(runMessageAnchor('r1', [{ id: 'u1', runId: 'r1', role: 'user' }], { r1: '' })).toBe('live-r1');
  });
  it('does not attach unloaded historical operations to the latest message', () => {
    expect(runMessageAnchor('old', [{ id: 'u1', runId: 'new', role: 'user' }], {})).toBeNull();
  });
});
