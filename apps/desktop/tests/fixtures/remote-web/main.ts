import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { buildHtmlRuntime } from '../../../../web/src/features/html/html-runtime';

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
  await listen<string>('desktop:open-url', event => {
    history.pushState(null, '', event.payload);
    document.querySelector('h1')!.textContent = '内部页面跳转成功';
    void record('internal popup handled in workspace');
  });
  await listen('desktop:close-requested', () => {
    void invoke('complete_close');
  });
  await listen('desktop:quick-capture', () => {
    void record('native quick capture');
  });
  await invoke('desktop_ready');
  await record(`native ready ${__FIXTURE_VERSION__}`);
  if (location.pathname === '/documents/native-target') document.querySelector('h1')!.textContent = '内部页面跳转成功';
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
  const { configurePlatform } = await import('../../../../web/src/platform/runtime');
  configurePlatform({
    kind: 'desktop',
    apiOrigin: config.apiOrigin,
    fetch: async () => {
      throw new Error('No business API in fixture');
    },
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  const { DocumentEditor } = await import('../../../../web/src/features/editor/document-editor');
  const { createRoot } = await import('react-dom/client');
  const { createElement } = await import('react');
  const links = [
    { text: '正文内部链接', href: `${config.apiOrigin}/documents/native-target?block=target-block` },
    { text: '正文外部链接', href: 'http://127.0.0.1:5174/external' },
  ];
  createRoot(document.getElementById('editor-fixture')!).render(
    createElement(DocumentEditor, {
      editable: false,
      onChange: () => {},
      content: {
        type: 'doc',
        content: links.map((link, index) => ({
          type: 'paragraph',
          attrs: { blockId: `link-${index}` },
          content: [{ type: 'text', text: link.text, marks: [{ type: 'link', attrs: { href: link.href } }] }],
        })),
      },
      onOpenInternalLink: (documentId, block) => {
        history.pushState(null, '', `/documents/${documentId}?block=${block}`);
        document.querySelector('h1')!.textContent = '正文内部链接跳转成功';
        void record('document hyperlink handled in workspace');
      },
    }),
  );
  document.getElementById('html')!.onclick = () => {
    const instanceId = crypto.randomUUID();
    const host = document.createElement('iframe');
    host.title = 'HTML 沙箱验收';
    host.sandbox.add('allow-scripts');
    host.style.height = '300px';
    host.src = `/html-runtime-host.html#${instanceId}`;
    const runtime = buildHtmlRuntime(
      `<h1>HTML 预览正常</h1><button onclick="this.textContent='交互正常'">测试交互</button><script>
      try { parent.parent.document.body.dataset.compromised='yes'; } catch { document.body.append(Object.assign(document.createElement('p'), { textContent: '父页面访问已隔离' })); }
      (async () => {
        let denied = false;
        try { await window.__TAURI_INTERNALS__.invoke('desktop_config'); } catch { denied = true; }
        document.body.append(Object.assign(document.createElement('p'), { textContent: denied ? '原生权限已隔离' : '原生权限泄漏' }));
      })();
      </script>`,
      { instanceId, externalResources: false, excludedOrigins: [location.origin] },
    );
    window.addEventListener('message', event => {
      if (event.source !== host.contentWindow || event.data?.instanceId !== instanceId) return;
      if (event.data.type === 'dontskb-html-host-ready') {
        host.contentWindow?.postMessage({ type: 'dontskb-html-init', instanceId, srcdoc: runtime.srcdoc }, '*');
      } else if (event.data.type === 'dontskb-html-status') {
        void record(
          `HTML runtime ${event.data.status}; ${document.body.dataset.compromised ? 'parent access leaked' : 'parent untouched'}`,
        );
      }
    });
    document.body.append(host);
  };
}
void start().catch(() => {
  status.textContent = 'native bootstrap failed';
});
