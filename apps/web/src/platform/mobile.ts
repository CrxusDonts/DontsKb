import { invoke } from '@tauri-apps/api/core';
import { fetch as nativeFetch } from '@tauri-apps/plugin-http';
import { sessionStorageKey } from '../features/auth/auth-storage';
import {
  configureDesktopDeparture,
  configureDesktopNavigationGuards,
  configureDesktopReload,
  createDesktopLifecycle,
} from './desktop-lifecycle';
import { createDesktopTransport } from './desktop-transport';
import { assertMobileConfig, mobileLinkTarget } from './mobile-bridge';
import { mobileKeyboardOverlap } from './mobile-keyboard';
import { getMobileWindowInfo, initializeMobileWindow, subscribeMobileWindow } from './mobile-window';
import { configurePlatform } from './runtime';

export async function initializeMobile(): Promise<() => Promise<void>> {
  const config = await invoke<unknown>('mobile_config');
  assertMobileConfig(config);
  const session = await invoke<string | null>('mobile_read_refresh');
  const storage = new Map<string, string>();
  if (session !== null) storage.set(sessionStorageKey(config.apiOrigin), session);
  configurePlatform({
    kind: 'mobile',
    apiOrigin: config.apiOrigin,
    fetch: createDesktopTransport(config.apiOrigin, nativeFetch, config.allowLocalHttp ?? false, 'Android 客户端', [
      '8080',
    ]),
    storage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
      removeItem: key => {
        storage.delete(key);
      },
    },
    persistSession: value => invoke('mobile_write_refresh', { value }),
  });
  document.documentElement.dataset.platform = 'mobile';
  initializeMobileWindow();
  let keyboardHeight = 0;
  const updateKeyboard = () => {
    const overlap = mobileKeyboardOverlap(keyboardHeight, getMobileWindowInfo()?.height ?? innerHeight, innerHeight);
    document.documentElement.style.setProperty('--mobile-keyboard-overlap', `${overlap}px`);
  };
  window.addEventListener('resize', updateKeyboard);
  subscribeMobileWindow(updateKeyboard);
  window.addEventListener('dontskb:mobile-insets', event => {
    const detail = (
      event as CustomEvent<{
        top: number;
        bottom: number;
        left?: number;
        right?: number;
        keyboard: boolean;
        keyboardHeight?: number;
      }>
    ).detail;
    document.documentElement.style.setProperty('--mobile-safe-top', `${detail.top}px`);
    document.documentElement.style.setProperty('--mobile-safe-bottom', `${detail.bottom}px`);
    document.documentElement.style.setProperty('--mobile-safe-left', `${detail.left ?? 0}px`);
    document.documentElement.style.setProperty('--mobile-safe-right', `${detail.right ?? 0}px`);
    keyboardHeight = detail.keyboard ? (detail.keyboardHeight ?? 0) : 0;
    document.documentElement.dataset.keyboard = detail.keyboard ? 'open' : 'closed';
    updateKeyboard();
  });
  window.addEventListener('dontskb:mobile-status', event => {
    void import('../ui/notifications').then(({ notify }) => {
      notify({ topic: 'mobile-operation', message: (event as CustomEvent<string>).detail, tone: 'error' });
    });
  });
  const lifecycle = createDesktopLifecycle({
    complete: () => invoke('mobile_background'),
    reload: async () => {
      location.reload();
    },
    report: message => {
      if (message) window.dispatchEvent(new CustomEvent('dontskb:mobile-status', { detail: message }));
    },
  });
  configureDesktopDeparture(lifecycle.register);
  configureDesktopNavigationGuards(lifecycle.registerNavigationGuard);
  configureDesktopReload(lifecycle.reload);
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return;
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute('download')) return;
    const target = mobileLinkTarget(anchor.href, config.apiOrigin, location.origin);
    if (!target) {
      event.preventDefault();
      return;
    }
    if (target.kind === 'external') {
      event.preventDefault();
      void invoke('mobile_open_external', { url: target.href }).catch(() => {
        window.dispatchEvent(new CustomEvent('dontskb:mobile-status', { detail: '无法打开外部链接。' }));
      });
    } else if (new URL(anchor.href).origin === config.apiOrigin) {
      event.preventDefault();
      void lifecycle.navigate(async () => {
        const { router } = await import('../app/app');
        void router.navigate({ href: target.href });
      });
    }
  });
  window.addEventListener('dontskb:mobile-back', () => {
    const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
    if (dialog) {
      const cancel = new Event('cancel', { cancelable: true });
      if (dialog.dispatchEvent(cancel)) dialog.close();
      return;
    }
    if (!window.dispatchEvent(new Event('dontskb:mobile-back-action', { cancelable: true }))) return;
    void import('../app/app').then(({ router }) => {
      if (router.history.canGoBack()) router.history.back();
      else void lifecycle.close();
    });
  });
  return async () => {
    await invoke('mobile_ready');
  };
}

export async function saveMobileFile(blob: Blob, name: string): Promise<boolean> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  // Chunk the conversion to avoid a spread/argument limit on large attachments.
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return invoke<boolean>('mobile_save_file', {
    name,
    mimeType: blob.type || 'application/octet-stream',
    base64: btoa(parts.join('')),
  });
}
