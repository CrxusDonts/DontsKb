import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { fetch as nativeFetch } from '@tauri-apps/plugin-http';
import { platformAppActions } from './app-actions';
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
import { sessionStorageKey } from './session-storage-key';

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
      'desktop-status kb-glass-chrome kb-tabular [--kb-elevation:var(--kb-shadow-overlay)] fixed right-6 bottom-[max(1.5rem,env(safe-area-inset-bottom,0px))] max-md:bottom-[calc(94px+max(env(safe-area-inset-bottom,0px),var(--mobile-safe-bottom,0px)))] z-1000 max-w-[min(440px,calc(100vw-32px))] rounded-full px-4 py-2 font-kb-ui text-[13px] text-kb-ink motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]';
    status.setAttribute('role', 'status');
    document.body.append(status);
  }
  status.textContent = message;
}

export async function initializeDesktop(): Promise<() => Promise<void>> {
  const config = await invoke<unknown>('desktop_config');
  assertCompatibleBridge(config);
  const session = await invoke<string | null>('read_session');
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
    persistSession: value => invoke('write_session', { value }),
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
    platformAppActions.dispatch(
      {
        type: 'navigate',
        href: `${url.pathname}${url.search}${url.hash}`,
        onError: () => report('无法跳转，请稍后重试。'),
      },
      deliver => lifecycle.navigate(async () => deliver()),
    );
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
    platformAppActions.dispatch({
      type: 'quick-capture',
      onError: () => report('暂时无法打开收集箱，请检查登录状态。'),
    });
  });
  return async () => {
    await invoke('desktop_ready');
    if (config.updatesEnabled) checkUpdate(true);
  };
}

export async function saveDesktopFile(blob: Blob, name: string): Promise<boolean> {
  return invoke<boolean>('save_file', { name, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) });
}
