// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({
  invoke: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

import { initializeMobile } from '../../../src/platform/mobile';
import { configurePlatform, getPlatform } from '../../../src/platform/runtime';
import { sessionStorageKey } from '../../../src/platform/session-storage-key';

const browser = getPlatform();
const config = {
  bridgeVersion: 1,
  apiOrigin: 'https://kb.ddonts.com',
  version: '0.1.3',
  allowLocalHttp: false,
};

afterEach(() => {
  configurePlatform(browser);
  delete document.documentElement.dataset.platform;
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

it('rejects incompatible mobile bridge config before reading native session credentials', async () => {
  invoke.mockResolvedValue({ ...config, bridgeVersion: 2 });
  await expect(initializeMobile()).rejects.toThrow('Android 客户端版本不兼容');
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['mobile_config']);
  expect(getPlatform().kind).toBe('web');
});

it('preserves native credential failure and does not persist credentials in web storage', async () => {
  invoke.mockImplementation(async command => {
    if (command === 'mobile_config') return config;
    throw new Error('Android keystore unavailable');
  });
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  await expect(initializeMobile()).rejects.toThrow('Android keystore unavailable');
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['mobile_config', 'mobile_read_session']);
  expect(storage).not.toHaveBeenCalled();
  expect(getPlatform().kind).toBe('web');
});

it('reads, persists and clears opaque sessions through mobile_read_session and mobile_write_session', async () => {
  const credential = '{"protocol":"opaque-bearer-v1","origin":"https://kb.ddonts.com"}';
  invoke.mockImplementation(async command => {
    if (command === 'mobile_config') return config;
    if (command === 'mobile_read_session') return credential;
    return null;
  });
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const ready = await initializeMobile();
  const platform = getPlatform();
  expect(platform.kind).toBe('mobile');
  expect(platform.apiOrigin).toBe('https://kb.ddonts.com');
  expect(platform.storage.getItem(sessionStorageKey(config.apiOrigin))).toBe(credential);
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['mobile_config', 'mobile_read_session']);
  await ready();
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['mobile_config', 'mobile_read_session', 'mobile_ready']);
  await platform.persistSession?.(credential);
  await platform.persistSession?.(null);
  expect(invoke.mock.calls.slice(3)).toEqual([
    ['mobile_write_session', { value: credential }],
    ['mobile_write_session', { value: null }],
  ]);
  expect(storage).not.toHaveBeenCalled();
});
