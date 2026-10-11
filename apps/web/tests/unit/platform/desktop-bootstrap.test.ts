// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
import { initializeDesktop } from '../../../src/platform/desktop';
import { configurePlatform, getPlatform } from '../../../src/platform/runtime';
const browser = getPlatform();
const config = { bridgeVersion: 1, apiOrigin: 'https://kb.ddonts.com', updatesEnabled: false, allowLocalHttp: false };
afterEach(() => {
  configurePlatform(browser);
  vi.resetAllMocks();
});
it.each([undefined, 0, 2, '1'])('rejects incompatible bridge %s before reading credentials', async bridgeVersion => {
  invoke.mockResolvedValue({ ...config, bridgeVersion });
  await expect(initializeDesktop()).rejects.toThrow('请更新客户端');
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['desktop_config']);
  expect(getPlatform().kind).toBe('web');
});
it('rejects invalid config before reading Keychain', async () => {
  invoke.mockResolvedValue({ ...config, updatesEnabled: 'false' });
  await expect(initializeDesktop()).rejects.toThrow('请更新客户端');
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['desktop_config']);
});
it('preserves Keychain failure and does not persist credentials in web storage', async () => {
  invoke.mockImplementation(async command => {
    if (command === 'desktop_config') return config;
    throw new Error('Keychain denied');
  });
  const store = vi.spyOn(Storage.prototype, 'setItem');
  await expect(initializeDesktop()).rejects.toThrow('Keychain denied');
  expect(store).not.toHaveBeenCalled();
  expect(getPlatform().kind).toBe('web');
  store.mockRestore();
});

it('configures native transport before readiness without touching browser credentials', async () => {
  invoke.mockImplementation(async command => (command === 'desktop_config' ? config : null));
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const ready = await initializeDesktop();
  expect(getPlatform().kind).toBe('desktop');
  expect(getPlatform().apiOrigin).toBe('https://kb.ddonts.com');
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['desktop_config', 'read_refresh']);
  await ready();
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['desktop_config', 'read_refresh', 'desktop_ready']);
  expect(storage).not.toHaveBeenCalled();
  storage.mockRestore();
});
