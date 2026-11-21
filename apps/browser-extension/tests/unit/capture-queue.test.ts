import { SdkError } from '@dontskb/sdk';
import { expect, it, vi } from 'vitest';
import { CaptureQueue } from '../../src/capture-queue';
import { area, locks } from '../support/storage';

const input = {
  clientOperationId: '11111111-1111-4111-8111-111111111111',
  rawText: 'hello',
};
const identity = { id: 'user', username: 'workspace' };
const receipt = {
  id: 'c',
  revision: 1,
};
it('durably queues while signed out and sends exact input after authentication', async () => {
  const local = area();
  const queue = new CaptureQueue(local, locks());
  const body = structuredClone(input);
  const job = await queue.enqueue(body, 'https://kb.example');
  body.rawText = 'changed';
  await queue.run(null);
  expect((await queue.get(job.id))?.state).toBe('queued');
  const send = vi.fn(async () => receipt);
  await queue.run({ server: 'https://kb.example', identity, send });
  expect(send).toHaveBeenCalledWith(input);
  expect((await queue.get(job.id))?.receipt).toEqual(receipt);
});
it('serializes concurrent workers and enqueues without losing jobs', async () => {
  const local = area();
  const lock = locks();
  const a = new CaptureQueue(local, lock);
  const b = new CaptureQueue(local, lock);
  await Promise.all([
    a.enqueue(input, 'https://kb.example'),
    b.enqueue({ ...input, clientOperationId: '22222222-2222-4222-8222-222222222222' }, 'https://kb.example'),
  ]);
  const send = vi.fn(async () => receipt);
  await Promise.all([
    a.run({ server: 'https://kb.example', identity, send }),
    b.run({ server: 'https://kb.example', identity, send }),
  ]);
  expect(send).toHaveBeenCalledTimes(2);
});
it('restores a crashed sending request as unknown and replays its original operation', async () => {
  const local = area();
  const lock = locks();
  const queue = new CaptureQueue(local, lock);
  const job = await queue.enqueue(input, 'https://kb.example');
  await queue.run({
    server: 'https://kb.example',
    identity,
    send: async () => {
      throw new SdkError('unknown_outcome', 'secret detail');
    },
  });
  expect(await queue.get(job.id)).toMatchObject({ state: 'unknown', errorCode: 'OUTCOME_UNKNOWN' });
  const send = vi.fn(async () => receipt);
  await new CaptureQueue(local, lock).run({ server: 'https://kb.example', identity, send }, true);
  expect(send).toHaveBeenCalledWith(input);
});
it('fences late responses after logout and never sends jobs to another server', async () => {
  const queue = new CaptureQueue(area(), locks());
  const job = await queue.enqueue(input, 'https://kb.example');
  let finish!: (value: typeof receipt) => void;
  let started!: () => void;
  const start = new Promise<void>(resolve => {
    started = resolve;
  });
  const run = queue.run({
    server: 'https://kb.example',
    identity,
    send: () => {
      started();
      return new Promise(resolve => {
        finish = resolve;
      });
    },
  });
  await start;
  await queue.invalidate();
  finish(receipt);
  await run;
  expect((await queue.get(job.id))?.state).toBe('unknown');
  const send = vi.fn(async () => receipt);
  await queue.run({ server: 'https://other.example', identity, send }, true);
  expect(send).not.toHaveBeenCalled();
});
it('recovers a durable sending state after abrupt worker termination', async () => {
  const local = area();
  const lock = locks();
  const queue = new CaptureQueue(local, lock);
  const job = await queue.enqueue(input, 'https://kb.example');
  const persisted = local.data['dontskb.java.v1.captureQueue'] as { jobs: { state: string }[] };
  persisted.jobs[0]!.state = 'sending';
  const send = vi.fn(async () => receipt);
  await new CaptureQueue(local, lock).run({ server: 'https://kb.example', identity, send });
  expect(send).toHaveBeenCalledWith(input);
  expect((await queue.get(job.id))?.state).toBe('succeeded');
});
it('bounds automatic uncertain retries and does not expose server errors', async () => {
  let now = 0;
  const queue = new CaptureQueue(area(), locks(), () => now);
  const job = await queue.enqueue(input, 'https://kb.example');
  const send = vi.fn(async () => {
    throw new Error('Bearer credential-secret');
  });
  for (let index = 0; index < 5; index++) {
    await queue.run({ server: 'https://kb.example', identity, send });
    now += 1000000;
  }
  expect(send).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(await queue.get(job.id))).not.toContain('credential-secret');
});
it('binds uncertain writes to their account and never replays them under another account', async () => {
  const queue = new CaptureQueue(area(), locks());
  const job = await queue.enqueue(input, 'https://kb.example', identity);
  await queue.run({
    server: 'https://kb.example',
    identity,
    send: async () => {
      throw new Error('network');
    },
  });
  const send = vi.fn(async () => receipt);
  await queue.run({ server: 'https://kb.example', identity: { ...identity, id: 'another-user' }, send }, true);
  expect(send).not.toHaveBeenCalled();
  expect((await queue.get(job.id))?.state).toBe('unknown');
});
it('sends bounded batches so the event can finish before the worker lifetime limit', async () => {
  const queue = new CaptureQueue(area(), locks());
  for (let index = 0; index < 7; index++)
    await queue.enqueue({ ...input, clientOperationId: crypto.randomUUID() }, 'https://kb.example');
  const send = vi.fn(async () => receipt);
  await queue.run({ server: 'https://kb.example', identity, send });
  expect(send).toHaveBeenCalledTimes(5);
  await queue.run({ server: 'https://kb.example', identity, send });
  expect(send).toHaveBeenCalledTimes(7);
});
it('does not start a stale sender that was waiting behind another worker at logout', async () => {
  const local = area();
  const lock = locks();
  const queue = new CaptureQueue(local, lock);
  await queue.enqueue(input, 'https://kb.example');
  let release!: () => void;
  let held!: () => void;
  const acquired = new Promise<void>(resolve => {
    held = resolve;
  });
  const blocker = lock('queue-worker', async () => {
    held();
    await new Promise<void>(resolve => {
      release = resolve;
    });
  });
  await acquired;
  let current = true;
  const send = vi.fn(async () => receipt);
  const run = queue.run({ server: 'https://kb.example', identity, send, isCurrent: () => current });
  current = false;
  await queue.invalidate();
  release();
  await Promise.all([run, blocker]);
  expect(send).not.toHaveBeenCalled();
});
it('explicit retry selects only one failed job and preserves its operation and account binding', async () => {
  const queue = new CaptureQueue(area(), locks());
  const a = await queue.enqueue(input, 'https://kb.example', identity);
  const b = await queue.enqueue({ ...input, clientOperationId: crypto.randomUUID() }, 'https://kb.example', identity);
  await queue.run({
    server: 'https://kb.example',
    identity,
    send: async () => {
      throw new SdkError('http', 'rejected', { status: 422 });
    },
  });
  const send = vi.fn(async () => receipt);
  await expect(queue.retry(a.id, { server: 'https://other.example', identity, send })).rejects.toThrow(
    'JOB_ACCOUNT_MISMATCH',
  );
  await queue.retry(a.id, { server: 'https://kb.example', identity, send });
  expect(send).toHaveBeenCalledExactlyOnceWith(input);
  expect((await queue.get(b.id))?.state).toBe('failed');
  expect((await queue.recent('https://kb.example', identity)).map(j => j.id)).toContain(a.id);
});

it.each([404, 405, 415])('classifies HTTP %s as deterministic failed without automatic retries', async status => {
  let now = 0;
  const queue = new CaptureQueue(area(), locks(), () => now);
  const job = await queue.enqueue(input, 'https://kb.example', identity);
  const send = vi.fn(async () => {
    throw new SdkError('http', 'rejected', { status });
  });
  for (let i = 0; i < 3; i++) {
    await queue.run({ server: 'https://kb.example', identity, send });
    now += 1_000_000;
  }
  expect(send).toHaveBeenCalledTimes(1);
  expect(await queue.get(job.id)).toMatchObject({ state: 'failed', errorCode: 'CAPTURE_REJECTED' });
});
