import { describe, expect, it } from 'vitest';
import { agentDocumentTarget, readAgentStream, safeAgentUrl } from '../../../../src/features/agent/agent-stream';
describe('agent stream', () => {
  it('reassembles split utf8 frames and ignores heartbeats', async () => {
    const bytes = new TextEncoder().encode(': heartbeat\n\ndata: {"text":"你好"}\n\ndata: {"sequence":2}\n\n');
    const stream = new ReadableStream({
      start(controller) {
        for (let index = 0; index < bytes.length; index += 3) controller.enqueue(bytes.slice(index, index + 3));
        controller.close();
      },
    });
    const events: unknown[] = [];
    await readAgentStream(new Response(stream), value => events.push(value), new AbortController().signal);
    expect(events).toEqual([{ text: '你好' }, { sequence: 2 }]);
  });
  it('blocks executable URLs and allows document citations', () => {
    expect(safeAgentUrl('javascript:alert(1)')).toBe('');
    expect(safeAgentUrl('data:text/html,hello')).toBe('');
    expect(safeAgentUrl('/documents/abc-123#block-1')).toBe('/documents/abc-123#block-1');
    expect(safeAgentUrl('https://example.com/source')).toBe('https://example.com/source');
  });
});

it('preserves block navigation and rejects unrelated document URL parameters', () => {
  expect(agentDocumentTarget('/documents/abc?block=section%20one')).toEqual({
    documentId: 'abc',
    block: 'section one',
  });
  expect(agentDocumentTarget('/documents/abc#block-section')).toEqual({ documentId: 'abc', block: 'section' });
  expect(agentDocumentTarget('/documents/abc?token=secret')).toBeNull();
  expect(agentDocumentTarget('https://other.test/documents/abc')).toBeNull();
  expect(agentDocumentTarget('/documents/abc?block=%00')).toBeNull();
});
