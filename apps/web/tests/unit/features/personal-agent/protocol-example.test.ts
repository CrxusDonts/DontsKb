import { readFileSync } from 'node:fs';
import type { BackendComponents } from '@dontskb/api-client';
import { expect, it } from 'vitest';
import {
  applyTaskEvent,
  mergeMessageReceipt,
  parseTaskEvents,
  type TaskEvent,
  TaskResyncRequired,
  type TaskSnapshot,
} from '../../../../src/features/personal-agent/runtime/task-stream';

import { parseRichBlock } from '../../../../src/features/rich-blocks';

// Reuse the published example so the guide and the actual Web client exercise the same conversation.
const example: {
  snapshot: { data: TaskSnapshot };
  send: { response: { data: BackendComponents['schemas']['AgentMessageAccepted'] } };
  confirm: { request: { digest: string }; response: { data: { id: string; taskId: string } } };
  events: TaskEvent[];
} = JSON.parse(readFileSync(new URL('../../../../../../docs/examples/agent-edit.json', import.meta.url), 'utf8'));

async function* frames() {
  const encoder = new TextEncoder();
  for (const event of example.events) {
    yield encoder.encode(`id:${event.sequence}\nevent:${event.kind}\ndata:${JSON.stringify(event)}\n\n`);
  }
}

it.each([40, 43, 50])('replays the documented edit with a send receipt after sequence %i', async receiptAt => {
  let state = example.snapshot.data;
  const { id, taskId } = example.confirm.response.data;
  const receipt = example.send.response.data;
  if (receiptAt === state.sequence) state = mergeMessageReceipt(state, receipt);
  const results = [];
  for await (const event of parseTaskEvents(frames(), state.conversation.id)) {
    expect(event.sequence).toBe(state.sequence + 1);
    state = applyTaskEvent(state, event);
    if (receiptAt === event.sequence) state = mergeMessageReceipt(state, receipt);
    const task = state.tasks[0];
    if (event.sequence === 44) {
      expect(task).toMatchObject({
        id: taskId,
        status: 'waiting_confirmation',
        proposals: [{ id, status: 'pending', digest: example.confirm.request.digest }],
      });
    }
    if (event.sequence === 45) {
      expect(event.kind).toBe('approval');
      expect(task).toMatchObject({ status: 'queued', proposals: [example.confirm.response.data] });
    }
    if (event.kind === 'result') {
      expect(task).toMatchObject({ id: taskId, proposals: [example.confirm.response.data] });
      results.push([event.sequence, task?.status]);
    }
    if (event.kind === 'message_closed') expect(task?.status).toBe('running');
  }
  expect(results).toEqual([[50, 'completed']]);
  expect(state.messages).toHaveLength(1);
  expect(state.tasks).toMatchObject([{ answer: '已保存第 8 版，时序图保持不变。' }]);
});

it('requires a snapshot for unknown events or sequence gaps, and ignores duplicates', async () => {
  const initial = example.snapshot.data;
  const [first, second] = example.events;
  const next = applyTaskEvent(initial, first!);
  expect(applyTaskEvent(next, first!)).toEqual(next);
  expect(() => applyTaskEvent(initial, second!)).toThrow(TaskResyncRequired);
  const unknown = { ...first, kind: 'future_event' };
  async function* stream() {
    yield new TextEncoder().encode(`data:${JSON.stringify(unknown)}\n\n`);
  }
  await expect(parseTaskEvents(stream(), initial.conversation.id).next()).rejects.toThrow(TaskResyncRequired);
});

const limits: { language: string; field: string; max: number; base: object; item: object }[] = JSON.parse(
  readFileSync(new URL('../../../../../../contracts/agent/rich-blocks.json', import.meta.url), 'utf8'),
);
it.each(limits)('shares $language.$field limits with Java and Flutter', ({ language, field, max, base, item }) => {
  for (const count of [0, 1, max, max + 1]) {
    const body = JSON.stringify({ ...base, [field]: Array(count).fill(item) });
    expect(parseRichBlock(language, body).ok).toBe(count > 0 && count <= max);
  }
});
