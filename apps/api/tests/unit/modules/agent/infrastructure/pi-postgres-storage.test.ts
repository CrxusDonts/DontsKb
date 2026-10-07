import { TODO_CONTEXT } from '@earendil-works/chord/context';
import { type EntryId, ROOT_CONVERSATION_ID } from '@earendil-works/pi-durable';
import { expect, it } from 'vitest';
import { restorePiStorage } from '../../../../../src/modules/agent/infrastructure/pi-postgres-storage';

it('restores the official typed projection from committed batches in journal order', async () => {
  const storage = restorePiStorage(
    [
      { seq: 1, writes: [{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }] },
      {
        seq: 2,
        writes: [
          {
            type: 'entry',
            value: { id: 2 as EntryId, conversationId: ROOT_CONVERSATION_ID, kind: 'note', data: { text: 'durable' } },
          },
        ],
      },
    ],
    2,
  );
  expect(await storage.entry(ROOT_CONVERSATION_ID, 2 as EntryId, TODO_CONTEXT)).toEqual({
    entry: { id: 2, conversationId: 1, kind: 'note', data: { text: 'durable' } },
    commitSeq: 2,
  });
});

it('rejects missing journal batches even when the final sequence matches metadata', () => {
  expect(() =>
    restorePiStorage([{ seq: 2, writes: [{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }] }], 2),
  ).toThrow('incomplete');
});

it('rejects journal metadata that claims an uncommitted batch', () => {
  expect(() => restorePiStorage([], 1)).toThrow('does not match metadata');
});

it('rejects a committed batch that violates Pi global ID uniqueness', () => {
  expect(() =>
    restorePiStorage(
      [
        { seq: 1, writes: [{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }] },
        { seq: 2, writes: [{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }] },
      ],
      2,
    ),
  ).toThrow('already belongs');
});
