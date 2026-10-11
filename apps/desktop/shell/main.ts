import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
const status = document.getElementById('status')!;
const title = document.getElementById('title')!;
const retry = document.getElementById('retry') as HTMLButtonElement;
const update = document.getElementById('update') as HTMLButtonElement;
const report = (message: string) => {
  status.textContent = message;
};
function failed() {
  title.textContent = '暂时无法打开 DontsKb';
  retry.hidden = false;
}
async function load() {
  retry.disabled = true;
  report('正在连接工作区…');
  try {
    await invoke('load_workspace');
  } catch {
    failed();
    report('工作区暂时无法连接，请检查网络后重试。');
  } finally {
    retry.disabled = false;
  }
}
async function checkUpdate() {
  if (update.disabled) return;
  update.disabled = true;
  try {
    const message = await invoke<string>('check_update', { silent: false });
    if (message) report(message);
  } catch {
    report('无法检查更新，请稍后重试。');
  } finally {
    update.disabled = false;
  }
}
retry.onclick = () => void load();
update.onclick = () => void checkUpdate();
async function start() {
  await listen('desktop:load-failed', () => {
    failed();
    report('工作区暂时无法连接，请检查网络后重试。');
  });
  await listen<string>('desktop:update-progress', event => report(event.payload));
  await listen('desktop:check-update', () => void checkUpdate());
  await listen('desktop:restart-requested', () => {
    void invoke('complete_restart').catch(() => report('无法重启，请稍后退出重开。'));
  });
  const result = await invoke<{ phase: 'starting' | 'failed'; message: string }>('shell_status');
  report(result.message);
  if (result.phase === 'failed') failed();
  else await load();
}
void start().catch(() => {
  failed();
  report('启动服务暂时不可用，请重新打开客户端。');
});
