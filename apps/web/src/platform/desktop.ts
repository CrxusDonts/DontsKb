import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { fetch as nativeFetch } from '@tauri-apps/plugin-http';
import { sessionStorageKey } from '../features/auth/auth-storage';
import { assertCompatibleBridge } from './desktop-bridge';
import { freezeDesktopEditing } from './desktop-freeze';
import {
  configureDesktopDeparture,
  configureDesktopNavigationGuards,
  configureDesktopReload,
  createDesktopLifecycle,
  requestDesktopReload,
} from './desktop-lifecycle';
import { createDesktopTransport } from './desktop-transport';
import { installPreloadRecovery } from './preload-recovery';
import { configurePlatform } from './runtime';

function report(message: string | null) {
  let status = document.getElementById('desktop-status');
  if (message === null) {
    status?.remove();
    return;
  }
  if (status === null) {
    status = document.createElement('div');
    status.id = 'desktop-status';
    status.className =
      'desktop-status fixed right-6 bottom-6 z-1000 max-w-[min(440px,calc(100vw-48px))] rounded-xl border border-solid border-kb-line bg-kb-surface px-4 py-3 text-sm text-kb-fg shadow-kb-overlay';
    status.setAttribute('role', 'status');
    document.body.append(status);
  }
  status.textContent = message;
}

export async function initializeDesktop(): Promise<() => Promise<void>> {
  const config = await invoke<unknown>('desktop_config');
  assertCompatibleBridge(config);
  const session = await invoke<string | null>('read_refresh');
  const storage = new Map<string, string>();
  if (session !== null) storage.set(sessionStorageKey(config.apiOrigin), session);
  configurePlatform({
    kind: 'desktop',
    apiOrigin: config.apiOrigin,
    fetch: createDesktopTransport(config.apiOrigin, nativeFetch, config.allowLocalHttp),
    storage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
      removeItem: key => {
        storage.delete(key);
      },
    },
    persistSession: value => invoke('write_refresh', { value }),
  });
  const lifecycle = createDesktopLifecycle({
    complete: () => invoke('complete_close'),
    restart: () => invoke('complete_restart'),
    reload: async () => window.location.reload(),
    report,
    freeze: freezeDesktopEditing,
  });
  configureDesktopDeparture(lifecycle.register);
  configureDesktopNavigationGuards(lifecycle.registerNavigationGuard);
  configureDesktopReload(lifecycle.reload);
  installPreloadRecovery({ requestReload: requestDesktopReload });
  await listen<string>('desktop:open-url', event => {
    let url: URL;
    try {
      url = new URL(event.payload);
      if (
        url.origin !== location.origin ||
        url.pathname.startsWith('//') ||
        url.username ||
        url.password ||
        !['http:', 'https:'].includes(url.protocol)
      )
        return;
    } catch {
      return;
    }
    void lifecycle.navigate(async () => {
      const { router } = await import('../app/app');
      // A cancelled history blocker leaves TanStack's navigation promise pending.
      // Route blockers own their dialogs; do not keep native input/exit frozen.
      void router
        .navigate({ href: `${url.pathname}${url.search}${url.hash}` })
        .catch(() => report('无法跳转，请稍后重试。'));
    });
  });
  await listen('desktop:close-requested', () => {
    void lifecycle.close();
  });
  let checkingUpdate = false;
  await listen<string>('desktop:update-progress', event => report(event.payload));
  await listen('desktop:restart-requested', () => {
    void lifecycle.restart();
  });
  const checkUpdate = (silent = false) => {
    if (checkingUpdate) return;
    checkingUpdate = true;
    if (!silent) report('正在检查更新…');
    void invoke<string>('check_update', { silent })
      .then(
        message => {
          if (message) report(message);
        },
        () => {
          if (!silent) report('无法检查更新，请稍后重试。');
        },
      )
      .finally(() => {
        checkingUpdate = false;
      });
  };
  await listen('desktop:check-update', () => checkUpdate());
  await listen('desktop:quick-capture', () => {
    void import('../app/app')
      .then(async ({ router }) => {
        await router.navigate({ to: '/captures' });
        if (router.state.location.pathname !== '/captures') return;
        // Wait for the inbox's effect to register its existing compose action.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            window.dispatchEvent(new Event('dontskb:capture-compose'));
          }),
        );
      })
      .catch(() => report('暂时无法打开收集箱，请检查登录状态。'));
  });
  return async () => {
    await invoke('desktop_ready');
    if (config.updatesEnabled) checkUpdate(true);
  };
}

export async function saveDesktopFile(blob: Blob, name: string): Promise<boolean> {
  return invoke<boolean>('save_file', { name, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) });
}
