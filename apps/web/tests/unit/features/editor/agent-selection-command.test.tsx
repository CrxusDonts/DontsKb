import { expect, it, vi } from 'vitest';
import { startAgentSelectionCommand } from '../../../../src/features/editor/agent-selection-command';

it('opens an explicit selected edit intent then settles only with the acknowledged revision', async () => {
  const events: { preparing: boolean; settled: boolean; operationId: string; context: { baseRevision: number } }[] = [];
  const listener = (event: Event) => events.push((event as CustomEvent).detail);
  window.addEventListener('dontskb:agent-command', listener);
  try {
    const content = { type: 'doc' as const, content: [] };
    const prepareEdit = vi.fn(async () => 9);
    await startAgentSelectionCommand({
      documentId: 'doc',
      title: 'Draft',
      baseRevision: 2,
      snapshot: {
        content,
        text: 'Selected',
        blockIds: ['p'],
        selectionRanges: [{ blockId: 'p', from: 1, to: 9, selectedText: 'Selected' }],
      },
      command: 'shorten',
      prepareEdit,
    });
    expect(prepareEdit).toHaveBeenCalledWith({ content, title: 'Draft' });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ preparing: true, settled: false, context: { baseRevision: 2 } });
    expect(events[1]).toMatchObject({
      preparing: false,
      settled: true,
      operationId: events[0]?.operationId,
      context: { baseRevision: 9 },
    });
  } finally {
    window.removeEventListener('dontskb:agent-command', listener);
  }
});

it('only asks about complex selected content and never attempts a save for read-only questions', async () => {
  const prepareEdit = vi.fn();
  await startAgentSelectionCommand({
    documentId: 'doc',
    title: 'Draft',
    baseRevision: 2,
    snapshot: {
      content: { type: 'doc', content: [] },
      text: 'Complex',
      blockIds: [],
      selectionRanges: [],
      editError: 'Only text can be edited',
    },
    command: 'ask',
    prepareEdit,
  });
  expect(prepareEdit).not.toHaveBeenCalled();
});
