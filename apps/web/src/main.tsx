import './styles/tokens.css';
import './styles/workspace.css';
import './styles/desktop.css';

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
  main.className = 'login-page';
  const panel = document.createElement('section');
  panel.className = 'login-panel';
  const title = document.createElement('h1');
  title.textContent = '暂时无法打开 DontsKb';
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = __DESKTOP__
    ? '桌面服务初始化失败，请确认应用可以访问 macOS 钥匙串后重试。登录信息不会保存到普通文件中。'
    : '页面加载失败，请检查网络连接后重试。';
  const retry = document.createElement('button');
  retry.className = 'primary-button';
  retry.textContent = '重新打开';
  retry.onclick = () => window.location.reload();
  panel.append(title, message, retry);
  main.append(panel);
  root.append(main);
});
