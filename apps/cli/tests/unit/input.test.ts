import { getEventListeners } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readTextInput } from '../../src/input.js';

afterEach(() => vi.restoreAllMocks());

function stdin() {
  const stream = new PassThrough();
  // The input reader needs only the Readable interface; no terminal methods are exercised.
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(stream as unknown as typeof process.stdin);
  return stream;
}

describe('cancellable text input', () => {
  it('discards buffered stdin and releases stream and abort listeners on cancellation', async () => {
    const stream = stdin();
    const controller = new AbortController();
    const pending = readTextInput('-', 'text-file', controller.signal);
    stream.write('private incomplete text');
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'canceled', exitCode: 130 });
    expect(stream.isPaused()).toBe(true);
    for (const event of ['data', 'end', 'error']) expect(stream.listenerCount(event)).toBe(0);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
    stream.destroy();
  });
  it('removes listeners after EOF while preserving input bytes', async () => {
    const stream = stdin();
    const controller = new AbortController();
    const pending = readTextInput('-', 'text-file', controller.signal);
    stream.end('中文\n');
    await expect(pending).resolves.toBe('中文\n');
    for (const event of ['data', 'end', 'error']) expect(stream.listenerCount(event)).toBe(0);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
  });
  it('rejects an already aborted signal without adding stdin listeners', async () => {
    const stream = stdin();
    await expect(readTextInput('-', 'text-file', AbortSignal.abort())).rejects.toMatchObject({ code: 'canceled' });
    expect(stream.listenerCount('data')).toBe(0);
    stream.destroy();
  });
});
