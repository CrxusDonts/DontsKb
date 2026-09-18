import { afterEach, expect, it, vi } from 'vitest';
import { freezeDesktopEditing } from '../../../src/platform/desktop-freeze';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('continues closing when a hidden WebView stops delivering animation frames', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 1),
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  let thaw: (() => void) | undefined;
  const freezing = freezeDesktopEditing().then(release => {
    thaw = release;
  });
  expect(root.inert).toBe(true);
  await vi.advanceTimersByTimeAsync(250);
  expect(thaw).toBeTypeOf('function');
  await freezing;
  thaw?.();
  expect(root.inert).toBe(false);
});
