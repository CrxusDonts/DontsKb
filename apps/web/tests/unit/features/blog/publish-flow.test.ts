import { expect, it, vi } from 'vitest';
import { PublishFlow } from '../../../../src/features/blog/publish-flow';

it('waits for confirmed saving, rejects stale preparation and retries one immutable publication operation', async () => {
  const prepare = vi.fn(async () => ({ id: 'preview' }));
  const publish = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue({ version: 1 });
  const flow = new PublishFlow(prepare, publish);
  await expect(
    flow.prepare(async () => {
      throw new Error('conflict');
    }),
  ).rejects.toThrow('conflict');
  expect(prepare).not.toHaveBeenCalled();
  let release!: (value: number) => void;
  const saving = new Promise<number>(resolve => {
    release = resolve;
  });
  const pending = flow.prepare(() => saving);
  flow.invalidate();
  release(2);
  await expect(pending).rejects.toThrow('重新预览');
  expect(prepare).not.toHaveBeenCalled();
  await flow.prepare(async () => 3);
  await expect(flow.confirm()).rejects.toThrow('network');
  expect(() => flow.invalidate()).toThrow('结果');
  await flow.confirm();
  expect(publish.mock.calls[0]).toEqual(publish.mock.calls[1]);
  expect(publish.mock.calls[0]?.[0]).toMatchObject({ previewId: 'preview', operationId: expect.any(String) });
});

it('restores an uncertain operation after a reload instead of preparing another version', async () => {
  let stored: { previewId: string; operationId: string } | null = null;
  const storage = {
    load: () => stored,
    save: (value: typeof stored) => {
      stored = value;
    },
  };
  const publish = vi.fn().mockRejectedValueOnce(new Error('lost response')).mockResolvedValue({ version: 1 });
  const first = new PublishFlow(async () => ({ id: 'preview' }), publish, storage);
  await first.prepare(async () => 1);
  await expect(first.confirm()).rejects.toThrow('lost response');
  const restored = new PublishFlow(
    async () => {
      throw new Error('must replay');
    },
    publish,
    storage,
  );
  await restored.confirm();
  expect(publish.mock.calls[0]).toEqual(publish.mock.calls[1]);
  expect(stored).toBeNull();
});

it('blocks first dispatch when storage fails and preserves an already dispatched operation during retry', async () => {
  let failing = true;
  const storage = {
    load: () => null,
    save: vi.fn(() => {
      if (failing) throw new Error('disabled');
    }),
  };
  const publish = vi.fn().mockRejectedValueOnce(new Error('lost response')).mockResolvedValue({ version: 1 });
  const flow = new PublishFlow(async () => ({ id: 'preview' }), publish, storage);
  await flow.prepare(async () => 1);
  expect(() => flow.confirm()).toThrow('会话存储');
  expect(publish).not.toHaveBeenCalled();
  expect(flow.pending).toBeNull();
  failing = false;
  await expect(flow.confirm()).rejects.toThrow('lost response');
  const original = flow.pending;
  failing = true;
  await expect(flow.confirm()).rejects.toThrow('disabled');
  expect(flow.pending).toBe(original);
  expect(publish.mock.calls[0]).toEqual(publish.mock.calls[1]);
  expect(() => flow.invalidate()).toThrow('结果');
  failing = false;
  await flow.confirm();
  expect(publish.mock.calls[2]).toEqual(publish.mock.calls[0]);
});
