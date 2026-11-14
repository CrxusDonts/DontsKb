import { describe, expect, it, vi } from 'vitest';
import { createPlatformAppActions } from '../../../src/platform/app-actions';
import { createDesktopLifecycle } from '../../../src/platform/desktop-lifecycle';

describe('platform application actions', () => {
  it('delivers an open-link action after an active close operation is cancelled', async () => {
    const actions = createPlatformAppActions();
    let allowClose!: (value: boolean) => void;
    const closeGuard = new Promise<boolean>(resolve => {
      allowClose = resolve;
    });
    const lifecycle = createDesktopLifecycle({ complete: async () => {}, report: () => {} });
    lifecycle.register(() => closeGuard);
    const closing = lifecycle.close();
    const received = vi.fn();
    actions.register(received);
    const action = { type: 'navigate' as const, href: '/documents/queued' };
    actions.dispatch(action, deliver => lifecycle.navigate(async () => deliver()));
    expect(received).not.toHaveBeenCalled();
    allowClose(false);
    await closing;
    await vi.waitFor(() => expect(received).toHaveBeenCalledWith(action));
  });
  it('queues actions until registration and preserves their order', async () => {
    const actions = createPlatformAppActions();
    const calls: string[] = [];
    actions.dispatch({ type: 'navigate', href: '/one' });
    actions.dispatch({ type: 'back' });
    actions.dispatch({ type: 'quick-capture' });
    actions.register(action => {
      calls.push(action.type === 'navigate' ? action.href : action.type);
    });
    await Promise.resolve();
    expect(calls).toEqual(['/one', 'back', 'quick-capture']);
  });
  it('stops delivery after cleanup and flushes pending actions on the next registration', async () => {
    const actions = createPlatformAppActions();
    const first = vi.fn();
    const cleanup = actions.register(first);
    cleanup();
    actions.dispatch({ type: 'back' });
    expect(first).not.toHaveBeenCalled();
    const next = vi.fn();
    actions.register(next);
    await Promise.resolve();
    expect(next).toHaveBeenCalledWith({ type: 'back' });
  });
  it('waits for the navigation guard before delivering later actions', async () => {
    const actions = createPlatformAppActions();
    const calls: string[] = [];
    let release!: () => void;
    const guard = new Promise<void>(resolve => {
      release = resolve;
    });
    actions.dispatch({ type: 'navigate', href: '/one' }, async deliver => {
      calls.push('guard');
      await guard;
      deliver();
    });
    actions.dispatch({ type: 'quick-capture' });
    actions.register(action => {
      calls.push(action.type);
    });
    expect(calls).toEqual(['guard']);
    release();
    await vi.waitFor(() => expect(calls).toEqual(['guard', 'navigate', 'quick-capture']));
  });
  it('retains an action if the handler unregisters while its guard is pending', async () => {
    const actions = createPlatformAppActions();
    let release!: () => void;
    const guard = new Promise<void>(resolve => {
      release = resolve;
    });
    const first = vi.fn();
    const cleanup = actions.register(first);
    actions.dispatch({ type: 'back' }, async deliver => {
      await guard;
      deliver();
    });
    cleanup();
    release();
    await Promise.resolve();
    const next = vi.fn();
    actions.register(next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith({ type: 'back' }));
    expect(first).not.toHaveBeenCalled();
  });
});
