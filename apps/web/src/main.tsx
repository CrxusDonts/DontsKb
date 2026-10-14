import './styles/tailwind.css';
import './styles/tokens.css';
import './styles/workspace.css';
import './styles/desktop.css';
import './styles/html.css';

import { invoke, isTauri } from '@tauri-apps/api/core';
import { bootstrapPlatform } from './platform/bootstrap';
import { UnsupportedDesktopBridgeError } from './platform/desktop-bridge';
import { isAndroidRuntime } from './platform/mobile-bridge';

async function start() {
  const ready = await bootstrapPlatform();
  await import('./render-app');
  // React's initial effects register editor/collection departure guards.
  if (ready)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void ready?.();
      }),
    );
}

void start().catch(async error => {
  const root = document.getElementById('root')!;
  root.replaceChildren();
  const main = document.createElement('main');
  main.className = 'login-page grid min-h-dvh place-items-center bg-surface px-5 py-12 text-foreground';
  const panel = document.createElement('section');
  panel.className = 'login-panel w-full max-w-sm';
  const title = document.createElement('h1');
  title.className = 'm-0 text-[30px] font-semibold tracking-tight';
  title.textContent = '暂时无法打开 DontsKb';
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.className = 'my-5 text-sm leading-7 text-muted';
  message.textContent =
    error instanceof UnsupportedDesktopBridgeError
      ? error.message
      : isTauri()
        ? isAndroidRuntime()
          ? 'Android 服务初始化失败，请检查客户端版本及安全存储后重试。'
          : '页面或桌面服务初始化失败，请检查网络连接及 macOS 钥匙串访问权限后重试。'
        : '页面加载失败，请检查网络连接后重试。';
  const retry = document.createElement('button');
  retry.className =
    'primary-button box-border min-h-11 rounded-lg border-0 bg-accent px-4 py-2 text-sm font-medium text-accent-contrast hover:bg-accent-hover';
  retry.type = 'button';
  retry.textContent = '重新打开';
  retry.onclick = () => window.location.reload();
  panel.append(title, message, retry);
  main.append(panel);
  root.append(main);
  if (isTauri() && !isAndroidRuntime()) {
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen('desktop:restart-requested', () => {
          void invoke('complete_restart').catch(() => {
            message.textContent = '无法重启，请退出后重新打开客户端。';
          });
        }),
      )
      .catch(() => undefined);
    const update = document.createElement('button');
    update.className = retry.className;
    update.type = 'button';
    update.textContent = '检查客户端更新';
    update.onclick = () => {
      update.disabled = true;
      void invoke<string>('check_update', { silent: false })
        .then(
          text => {
            if (text) message.textContent = text;
          },
          () => {
            message.textContent = '无法检查更新，请稍后重试。';
          },
        )
        .finally(() => {
          update.disabled = false;
        });
    };
    panel.append(update);
  }
});
