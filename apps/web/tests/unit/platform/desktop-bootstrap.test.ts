// @vitest-environment jsdom
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { invoke, listen, navigate } = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn<(name: string, callback: (event: { payload: string }) => void) => Promise<() => void>>(
    async () => () => {},
  ),
  navigate: vi.fn(async () => {}),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen }));
vi.mock('../../../src/app/app', () => ({ router: { navigate } }));

import { createNativeActionHandler } from '../../../src/app/native-actions';
import { platformAppActions } from '../../../src/platform/app-actions';
import { initializeDesktop } from '../../../src/platform/desktop';
import { registerDesktopNavigationGuard } from '../../../src/platform/desktop-lifecycle';
import { configurePlatform, getPlatform } from '../../../src/platform/runtime';

const browser = getPlatform();
let unregisterActions: () => void;
beforeEach(() => {
  unregisterActions = platformAppActions.register(
    createNativeActionHandler({
      navigate,
      history: { canGoBack: () => false, back: () => {} },
      state: { location: { pathname: '/captures' } },
    }),
  );
});
const config = { bridgeVersion: 1, apiOrigin: 'https://kb.ddonts.com', updatesEnabled: false, allowLocalHttp: false };
afterEach(() => {
  unregisterActions();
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
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['desktop_config', 'read_session']);
  await ready();
  expect(invoke.mock.calls.map(call => call[0])).toEqual(['desktop_config', 'read_session', 'desktop_ready']);
  await getPlatform().persistSession?.('{"protocol":"opaque-bearer-v1"}');
  await getPlatform().persistSession?.(null);
  expect(invoke.mock.calls.slice(3)).toEqual([
    ['write_session', { value: '{"protocol":"opaque-bearer-v1"}' }],
    ['write_session', { value: null }],
  ]);
  expect(storage).not.toHaveBeenCalled();
  storage.mockRestore();
});

it('routes a native internal popup inside the workspace after persistence, without reloading the page', async () => {
  const listeners = new Map<string, (event: { payload: string }) => void>();
  listen.mockImplementation(async (name, handler) => {
    listeners.set(name, handler);
    return () => {};
  });
  invoke.mockImplementation(async command => (command === 'desktop_config' ? config : null));
  await initializeDesktop();
  const events: string[] = [];
  let accepted = false;
  const unregister = registerDesktopNavigationGuard(async () => {
    events.push('persist');
    return accepted;
  });
  const open = listeners.get('desktop:open-url')!;
  expect(typeof open).toBe('function');
  open({ payload: `${location.origin}/documents/next?block=target` });
  await waitFor(() => expect(events).toEqual(['persist']));
  expect(navigate).not.toHaveBeenCalled();
  // Let the cancellation transaction finish before sending the next popup.
  await waitFor(() => expect(document.getElementById('desktop-status')).toBeNull());
  accepted = true;
  open({ payload: `${location.origin}/documents/next?block=target` });
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: '/documents/next?block=target' }));
  expect(events).toEqual(['persist', 'persist']);
  unregister();
});

it('ignores foreign, credentialed and ambiguous native popup payloads', async () => {
  const listeners = new Map<string, (event: { payload: string }) => void>();
  listen.mockImplementation(async (name, handler) => {
    listeners.set(name, handler);
    return () => {};
  });
  invoke.mockImplementation(async command => (command === 'desktop_config' ? config : null));
  await initializeDesktop();
  const open = listeners.get('desktop:open-url')!;
  for (const payload of [
    'https://other.test/documents/a',
    'javascript:alert(1)',
    `${location.origin}//other.test/`,
    `${location.origin.replace('://', '://user@')}/documents/a`,
  ])
    open({ payload });
  await waitFor(() => expect(document.getElementById('desktop-status')).toBeNull());
  expect(navigate).not.toHaveBeenCalled();
});

it('releases native input and allows exit when a router blocker leaves navigation pending', async () => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  const listeners = new Map<string, (event: { payload: string }) => void>();
  listen.mockImplementation(async (name, handler) => {
    listeners.set(name, handler);
    return () => {};
  });
  invoke.mockImplementation(async command => (command === 'desktop_config' ? config : null));
  navigate.mockImplementation(() => new Promise<void>(() => {}));
  await initializeDesktop();
  listeners.get('desktop:open-url')!({ payload: `${location.origin}/documents/next` });
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  await waitFor(() => expect(root.inert).toBe(false));
  listeners.get('desktop:close-requested')!({ payload: '' });
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('complete_close'));
  await waitFor(() => expect(root.inert).toBe(false));
  root.remove();
});
it('keeps publishing management links in the native workspace', async () => {
  const listeners = new Map<string, (event: { payload: string }) => void>();
  listen.mockImplementation(async (name, handler) => {
    listeners.set(name, handler);
    return () => {};
  });
  invoke.mockImplementation(async command => (command === 'desktop_config' ? config : null));
  await initializeDesktop();
  listeners.get('desktop:open-url')!({ payload: `${location.origin}/publishing?tab=posts` });
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: '/publishing?tab=posts' }));
});
