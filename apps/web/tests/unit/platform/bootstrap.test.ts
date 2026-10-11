// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
const { native, initialize } = vi.hoisted(() => ({ native: vi.fn(), initialize: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: native }));
vi.mock('../../../src/platform/desktop', () => ({ initializeDesktop: initialize }));
import { bootstrapPlatform } from '../../../src/platform/bootstrap';
afterEach(() => vi.resetAllMocks());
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
