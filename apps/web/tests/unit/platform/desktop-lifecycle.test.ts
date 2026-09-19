import { describe, expect, it, vi } from 'vitest';
import { createDesktopLifecycle } from '../../../src/platform/desktop-lifecycle';

describe('desktop close lifecycle', () => {
  it('runs persistence guards before restart and leaves the app open on cancellation', async () => {
    const events: string[] = [];
    let accept = false;
    const lifecycle = createDesktopLifecycle({
      complete: async () => {
        events.push('close');
      },
      restart: async () => {
        events.push('restart');
      },
      report: () => {},
    });
    lifecycle.register(async () => {
      events.push('persist');
      return accept;
    });
    await lifecycle.restart();
    expect(events).toEqual(['persist']);
    accept = true;
    await lifecycle.restart();
    expect(events).toEqual(['persist', 'persist', 'restart']);
  });
  it('waits for durable departure and coalesces repeated close requests', async () => {
    let release!: (accepted: boolean) => void;
    const check = vi.fn(
      () =>
        new Promise<boolean>(resolve => {
          release = resolve;
        }),
    );
    const complete = vi.fn(async () => {});
    const lifecycle = createDesktopLifecycle({ complete, report: vi.fn() });
    lifecycle.register(check);
    const first = lifecycle.close();
    const second = lifecycle.close();
    expect(check).toHaveBeenCalledTimes(1);
    expect(complete).not.toHaveBeenCalled();
    release(true);
    await Promise.all([first, second]);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('does not exit after cancellation or failed persistence, and can retry', async () => {
    const complete = vi.fn(async () => {});
    const report = vi.fn();
    const lifecycle = createDesktopLifecycle({ complete, report });
    const check = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('disk')).mockResolvedValue(true);
    lifecycle.register(check);
    await lifecycle.close();
    await lifecycle.close();
    expect(complete).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith('无法安全退出，请检查本地草稿或正在上传的文件后重试。');
    await lifecycle.close();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('rechecks registration changes and checks nested guards before parents', async () => {
    const calls: string[] = [];
    const complete = vi.fn(async () => {});
    const lifecycle = createDesktopLifecycle({ complete, report: vi.fn() });
    lifecycle.register(async () => {
      calls.push('parent');
      return true;
    });
    lifecycle.register(async () => {
      calls.push('child');
      lifecycle.register(async () => false);
      return true;
    });
    await lifecycle.close();
    expect(calls).toEqual(['child', 'parent']);
    expect(complete).not.toHaveBeenCalled();
  });
});
