import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
declare const __FIXTURE_VERSION__: string;
const status = document.getElementById('status')!;
const version = document.getElementById('version')!;
version.textContent = `远端版本 ${__FIXTURE_VERSION__}`;
async function record(event: string) {
  status.textContent = event;
  await fetch('/__receipt', { method: 'POST', body: event });
}
async function start() {
  if (location.pathname.includes('untrusted')) {
    try {
      await invoke('desktop_config');
      parent.postMessage('UNEXPECTED native access', '*');
    } catch {
      parent.postMessage('untrusted frame denied', '*');
    }
    return;
  }
  const config = await invoke<{ bridgeVersion: number; apiOrigin: string }>('desktop_config');
  if (config.bridgeVersion !== 1 || config.apiOrigin !== 'http://127.0.0.1:3000') throw new Error('config mismatch');
  await listen('desktop:close-requested', () => {
    void invoke('complete_close');
  });
  await listen('desktop:quick-capture', () => {
    void record('native quick capture');
  });
  await invoke('desktop_ready');
  await record(`native ready ${__FIXTURE_VERSION__}`);
  document.getElementById('redirect')!.onclick = () => {
    location.href = '/redirect';
  };
  document.getElementById('reload')!.onclick = () => location.reload();
  document.getElementById('quit')!.onclick = () => {
    void invoke('complete_close');
  };
  document.getElementById('capture')!.onclick = () => {
    status.textContent = '使用窗口菜单的快速收集';
  };
  document.getElementById('save')!.onclick = () => {
    void invoke<boolean>('save_file', { name: 'dontskb-remote-check.txt', bytes: [114, 101, 109, 111, 116, 101] }).then(
      saved => record(saved ? 'native save accepted' : 'native save cancelled'),
    );
  };
  document.getElementById('frame')!.onclick = () => {
    const foreign = document.createElement('iframe');
    foreign.src = 'http://127.0.0.1:5174/untrusted.html';
    document.body.append(foreign);
    const sandbox = document.createElement('iframe');
    sandbox.sandbox.add('allow-scripts');
    sandbox.src = '/untrusted.html';
    document.body.append(sandbox);
    window.addEventListener('message', event => {
      if (event.source === foreign.contentWindow || event.source === sandbox.contentWindow)
        void record(String(event.data));
    });
  };
}
void start().catch(() => {
  status.textContent = 'native bootstrap failed';
});
