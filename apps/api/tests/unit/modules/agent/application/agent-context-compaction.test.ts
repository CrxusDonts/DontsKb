import { expect, it } from 'vitest';
import type { AssistantMessage, ToolResultMessage, Usage } from '@earendil-works/pi-ai';
import { compactAgentContext } from '../../../../../src/modules/agent/application/agent-context-compaction';
const usage: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
const user = (text: string) => ({ role: 'user' as const, content: text, timestamp: 1 });
const call = (id: string, name: string, args: Record<string, unknown>): AssistantMessage => ({
  role: 'assistant',
  content: [{ type: 'toolCall', id, name, arguments: args }],
  api: 'openai-responses',
  provider: 'openai',
  model: 'test',
  timestamp: 1,
  stopReason: 'toolUse',
  usage,
});
const answer = (text: string): AssistantMessage => ({
  role: 'assistant',
  content: [{ type: 'text', text }],
  api: 'openai-responses',
  provider: 'openai',
  model: 'test',
  timestamp: 1,
  stopReason: 'stop',
  usage,
});
const result = (toolCallId: string, toolName: string, value: unknown, isError = false): ToolResultMessage => ({
  role: 'toolResult',
  toolCallId,
  toolName,
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
  timestamp: 1,
});
const options = { compactAfterCharacters: 8000, keepRecentCharacters: 2500 };
function transcript() {
  return [
    user('Write the article'),
    call('c1', 'prepare_change', {
      documentId: 'doc-1',
      baseRevision: 16,
      summary: 'Add the table',
      edits: [{ type: 'replace', blockId: 'intro', markdown: 'x'.repeat(5000) }],
    }),
    result(
      'c1',
      'prepare_change',
      {
        error: {
          code: 'content_invalid',
          retryable: true,
          nextAction: 'Repair the issues.',
          detail: {
            issueCount: 2,
            issues: [{ code: 'invalid_structure', path: ['content', 0], blockId: 'tbl', message: 'Invalid table' }],
          },
        },
      },
      true,
    ),
    call('c2', 'read_document', { documentId: 'doc-1', view: 'outline' }),
    result('c2', 'read_document', { documentId: 'doc-1', revision: 16, title: 'MySQL 索引', text: 'y'.repeat(3000) }),
    call('c3', 'prepare_change', {
      documentId: 'doc-1',
      baseRevision: 16,
      summary: 'Add the diagram',
      edits: [{ type: 'insert', afterBlockId: 'intro', markdown: 'z'.repeat(2000) }],
    }),
    result('c3', 'prepare_change', {
      proposalId: 'proposal-9',
      status: 'pending',
      documentId: 'doc-1',
      baseRevision: 16,
      documentRevision: 16,
      summary: 'Add the diagram',
      message: 'Proposal saved.',
      text: 'w'.repeat(4000),
    }),
    answer('Done'),
  ];
}
it('leaves a transcript inside the budget untouched', () => {
  const messages = transcript().slice(0, 4);
  expect(compactAgentContext(messages, options)).toBe(messages);
});
it('compacts older tool calls and results while keeping the recent window verbatim', () => {
  const compacted = compactAgentContext(transcript(), options) as ReturnType<typeof transcript>;
  expect(compacted).toHaveLength(8);
  expect(compacted.map(message => message.role)).toEqual(transcript().map(message => message.role));
  // Pairing survives: every assistant toolCall still has its own toolResult at the same position.
  expect(compacted.filter(message => message.role === 'toolResult').map(message => message.toolCallId)).toEqual([
    'c1',
    'c2',
    'c3',
  ]);
  const recent = compacted[6] as ToolResultMessage;
  expect((recent.content[0] as { text: string }).text).toContain('w'.repeat(4000));
  expect((compacted[7] as AssistantMessage).content).toEqual([{ type: 'text', text: 'Done' }]);
});
it('keeps unresolved failures verbatim so the model can still repair them', () => {
  const compacted = compactAgentContext(transcript(), options) as ReturnType<typeof transcript>;
  const failure = compacted[2] as ToolResultMessage;
  expect(failure.isError).toBe(true);
  expect((failure.content[0] as { text: string }).text).toContain('invalid_structure');
});
it('drops elided write bodies from old arguments but keeps targeting facts and their size', () => {
  const compacted = compactAgentContext(transcript(), options) as ReturnType<typeof transcript>;
  const args = (compacted[1] as AssistantMessage).content[0] as { arguments: Record<string, unknown> };
  expect(JSON.stringify(args.arguments)).not.toContain('xxxx');
  expect(args.arguments).toMatchObject({
    compacted: expect.any(String),
    documentId: 'doc-1',
    baseRevision: 16,
    editCount: 1,
    edits: [{ type: 'replace', blockId: 'intro', markdownCharacters: 5000 }],
  });
  expect(args.arguments.originalCharacters).toBeGreaterThan(5000);
});
it('keeps revision and approval facts from old results instead of their prose', () => {
  const compacted = compactAgentContext(transcript(), options) as ReturnType<typeof transcript>;
  const text = ((compacted[4] as ToolResultMessage).content[0] as { text: string }).text;
  expect(text).not.toContain('yyyy');
  expect(JSON.parse(text)).toMatchObject({
    compacted: expect.any(String),
    documentId: 'doc-1',
    revision: 16,
    title: 'MySQL 索引',
  });
  expect(JSON.parse(text).originalCharacters).toBeGreaterThan(3000);
});
it('never throws and returns the original messages when a payload cannot be read', () => {
  const broken = [
    {
      role: 'toolResult',
      toolCallId: 'c1',
      toolName: 'read_document',
      content: [
        {
          type: 'text',
          get text(): string {
            throw new Error('private');
          },
        },
      ],
    },
    ...transcript(),
  ] as unknown as ReturnType<typeof transcript>;
  expect(compactAgentContext(broken, options)).toBe(broken);
});
