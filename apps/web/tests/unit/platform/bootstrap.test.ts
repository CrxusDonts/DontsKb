// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

const { native, initialize, initializeMobile } = vi.hoisted(() => ({
  native: vi.fn(),
  initialize: vi.fn(),
  initializeMobile: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: native }));
vi.mock('../../../src/platform/desktop', () => ({ initializeDesktop: initialize }));
vi.mock('../../../src/platform/mobile', () => ({ initializeMobile }));

import { bootstrapPlatform } from '../../../src/platform/bootstrap';

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
it('keeps a browser session on its browser platform', async () => {
  native.mockReturnValue(false);
  expect(await bootstrapPlatform()).toBeUndefined();
  expect(initialize).not.toHaveBeenCalled();
});
it('finishes native initialization before handing readiness to the renderer', async () => {
  native.mockReturnValue(true);
  const ready = async () => {};
  initialize.mockResolvedValue(ready);
  expect(await bootstrapPlatform()).toBe(ready);
});
it('does not downgrade a rejected native bootstrap into a browser session', async () => {
  native.mockReturnValue(true);
  initialize.mockRejectedValue(new Error('Keychain denied'));
  await expect(bootstrapPlatform()).rejects.toThrow('Keychain denied');
});

it('initializes Android independently of macOS commands', async () => {
  native.mockReturnValue(true);
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 17)' });
  const ready = async () => {};
  initializeMobile.mockResolvedValue(ready);
  expect(await bootstrapPlatform()).toBe(ready);
  expect(initialize).not.toHaveBeenCalled();
});

it('does not downgrade failed Android credentials into web storage', async () => {
  native.mockReturnValue(true);
  vi.stubGlobal('navigator', { userAgent: 'Android' });
  initializeMobile.mockRejectedValue(new Error('Android secure storage unavailable'));
  await expect(bootstrapPlatform()).rejects.toThrow('Android secure storage unavailable');
  expect(initialize).not.toHaveBeenCalled();
});
