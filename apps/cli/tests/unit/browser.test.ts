import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { openBrowser } from '../../src/browser.js';

describe('openBrowser', () => {
  it('waits for the child process spawn result before reporting success', async () => {
    const failed = new EventEmitter() as never;
    const failLaunch = vi.fn(() => {
      queueMicrotask(() => (failed as EventEmitter).emit('error', new Error('missing opener')));
      return failed;
    });
    await expect(openBrowser('https://kb.example.test', failLaunch as never)).resolves.toBe(false);

    const opened = Object.assign(new EventEmitter(), { unref: vi.fn() });
    const successLaunch = vi.fn(() => {
      queueMicrotask(() => opened.emit('spawn'));
      return opened;
    });
    await expect(openBrowser('https://kb.example.test', successLaunch as never)).resolves.toBe(true);
    expect(opened.unref).toHaveBeenCalledOnce();
  });
});
