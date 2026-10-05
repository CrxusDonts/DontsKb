import './styles/tailwind.css';
import './styles/tokens.css';
import './styles/workspace.css';
import './styles/desktop.css';
import './styles/html.css';

declare const __DESKTOP__: boolean;

async function start() {
  let ready: (() => Promise<void>) | undefined;
  if (__DESKTOP__) {
    const { initializeDesktop } = await import('./platform/desktop');
    ready = await initializeDesktop();
  }
  await import('./render-app');
  // React's initial effects register editor/collection departure guards.
  if (ready)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void ready?.();
      }),
    );
}

void start().catch(() => {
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
  message.textContent = __DESKTOP__
    ? '桌面服务初始化失败，请确认应用可以访问 macOS 钥匙串后重试。登录信息不会保存到普通文件中。'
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
});
