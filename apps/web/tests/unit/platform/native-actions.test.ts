// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createNativeActionHandler } from '../../../src/app/native-actions';

afterEach(() => vi.restoreAllMocks());

it('waits for inbox navigation and two frames before opening the composer', async () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    frames.push(callback);
    return frames.length;
  });
  let finish!: () => void;
  const navigation = new Promise<void>(resolve => {
    finish = resolve;
  });
  const router = {
    navigate: vi.fn(() => navigation),
    history: { canGoBack: () => false, back: vi.fn() },
    state: { location: { pathname: '/captures' } },
  };
  const compose = vi.fn();
  window.addEventListener('dontskb:capture-compose', compose);
  createNativeActionHandler(router)({ type: 'quick-capture' });
  expect(router.navigate).toHaveBeenCalledWith({ to: '/captures' });
  expect(compose).not.toHaveBeenCalled();
  finish();
  await navigation;
  await Promise.resolve();
  frames.shift()!(0);
  expect(compose).not.toHaveBeenCalled();
  frames.shift()!(0);
  expect(compose).toHaveBeenCalledOnce();
  window.removeEventListener('dontskb:capture-compose', compose);
});

it('uses history for back and the native fallback when history is empty', () => {
  const back = vi.fn();
  const fallback = vi.fn();
  const canGoBack = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
  const handler = createNativeActionHandler({
    navigate: vi.fn(async () => {}),
    history: { canGoBack, back },
    state: { location: { pathname: '/' } },
  });
  handler({ type: 'back', fallback });
  handler({ type: 'back', fallback });
  expect(back).toHaveBeenCalledOnce();
  expect(fallback).toHaveBeenCalledOnce();
});

it('reports a failed native navigation', async () => {
  const onError = vi.fn();
  const handler = createNativeActionHandler({
    navigate: vi.fn(async () => {
      throw new Error('failed');
    }),
    history: { canGoBack: () => false, back: () => {} },
    state: { location: { pathname: '/' } },
  });
  handler({ type: 'navigate', href: '/documents/a', onError });
  await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
});
