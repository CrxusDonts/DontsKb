import '../../../src/styles/tailwind.css';
import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserHistory, RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';
import { createAppRouter, router as defaultRouter } from '../../../src/app/app';
import type { DocumentApi, DocumentSnapshot } from '../../../src/features/documents/use-document';
import type { DocumentVersionApi } from '../../../src/features/documents/use-document-versions';
import type { DocumentTreeItem } from '../../../src/features/workspace/document-tree';
import { freezeDesktopEditing } from '../../../src/platform/desktop-freeze';
import {
  configureDesktopDeparture,
  configureDesktopNavigationGuards,
  createDesktopLifecycle,
} from '../../../src/platform/desktop-lifecycle';
import { installPreloadRecovery } from '../../../src/platform/preload-recovery';
import '../../../src/features/editor/editor-content.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

let releaseCreate: (() => void) | undefined;
let releaseCheckpoint: (() => void) | undefined;
let deferCreation = false;
let deferCheckpoint = false;
window.addEventListener('fixture:release-checkpoint', () => {
  releaseCheckpoint?.();
  deferCheckpoint = false;
});
let failWrites = false;
let failNetwork = false;
const nativePut = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
  if (failWrites && ['drafts', 'sessions'].includes(this.name))
    throw new DOMException('Fixture quota failure', 'QuotaExceededError');
  return nativePut.apply(this, args);
};
const controls = document.getElementById('controls')!;
const desktopClosed = document.createElement('p');
desktopClosed.setAttribute('role', 'status');
controls.append(desktopClosed);
const desktop = createDesktopLifecycle({
  complete: async () => {
    desktopClosed.textContent = '桌面已退出';
  },
  reload: async () => {
    desktopClosed.textContent = '桌面已重新加载';
  },
  report: message => {
    desktopClosed.dataset.closeStatus = message ?? '';
  },
  freeze: freezeDesktopEditing,
});
configureDesktopDeparture(desktop.register);
configureDesktopNavigationGuards(desktop.registerNavigationGuard);
installPreloadRecovery({ requestReload: desktop.reload });
for (const [label, action] of [
  ['模拟资源失效', () => window.dispatchEvent(new Event('vite:preloadError'))],
  [
    '模拟桌面退出',
    () => {
      void desktop.close();
    },
  ],
  [
    '模拟断网',
    () => {
      failNetwork = true;
    },
  ],
  [
    '启用草稿写入故障',
    () => {
      failWrites = true;
    },
  ],
  [
    '延迟创建响应',
    () => {
      deferCreation = true;
    },
  ],
  [
    '完成创建响应',
    () => {
      releaseCreate?.();
    },
  ],
  [
    '延迟检查点',
    () => {
      deferCheckpoint = true;
    },
  ],
  [
    '完成检查点',
    () => {
      releaseCheckpoint?.();
      deferCheckpoint = false;
    },
  ],
] as const) {
  const button = document.createElement('button');
  button.textContent = label;
  button.onclick = action;
  controls.append(button);
}
const parent: DocumentSnapshot = {
  id: 'fixture-parent',
  workspaceId: 'fixture-workspace',
  title: '原页面',
  revision: 1,
  updatedAt: new Date().toISOString(),
  contentSchemaVersion: 5,
  content: createEmptyDocument('fixture-parent-block'),
};
const other = { ...parent, id: 'fixture-other', title: '另一页面', content: createEmptyDocument('other-block') };
if (new URLSearchParams(location.search).has('hyperlinks')) {
  const href = `${location.origin}/documents/fixture-other?block=other-block`;
  parent.content = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'fixture-parent-block' },
        content: [{ type: 'text', text: '普通超链接到另一页面', marks: [{ type: 'link', attrs: { href } }] }],
      },
    ],
  } satisfies EditorDocument;
}
const documents = new Map([
  [parent.id, parent],
  [other.id, other],
]);
const tree: DocumentTreeItem[] = [
  { ...parent, parentId: null, sortOrder: 'a' },
  { ...other, parentId: null, sortOrder: 'b' },
];
const api: DocumentApi = {
  getDocument: async id => documents.get(id)!,
  createDocument: async input => {
    if (deferCreation)
      await new Promise<void>(resolve => {
        releaseCreate = resolve;
      });
    const document = { ...parent, ...input, id: crypto.randomUUID() };
    documents.set(document.id, document);
    tree.push({ ...document, parentId: input.parentId ?? null, sortOrder: String(tree.length) });
    return document;
  },
  listDocumentTree: async () => [...tree],
  listBacklinks: async () => [],
  updateDocument: async input => {
    if (failNetwork) throw new TypeError('Fixture network unavailable');
    const document = documents.get(input.documentId)!;
    documents.set(document.id, {
      ...document,
      content: input.content,
      title: input.title ?? document.title,
      revision: document.revision + 1,
    });
    return { revision: document.revision + 1 };
  },
  moveDocument: async () => {
    throw new Error('Not used by this fixture');
  },
};
const versions: DocumentVersionApi = {
  list: async () => ({ items: [], nextCursor: null }),
  get: async () => {
    throw new Error('Not used by this fixture');
  },
  restore: async () => {
    throw new Error('Not used by this fixture');
  },
  checkpoint: async (documentId, revision) => {
    desktopClosed.dataset.checkpoint = String(deferCheckpoint);
    if (deferCheckpoint)
      await new Promise<void>(resolve => {
        releaseCheckpoint = resolve;
      });
    return {
      id: crypto.randomUUID(),
      documentId,
      revision,
      contentSchemaVersion: 5,
      title: documents.get(documentId)!.title,
      actorId: 'fixture',
      source: 'web',
      reason: 'checkpoint',
      summary: '',
      createdAt: new Date().toISOString(),
    };
  },
};
// The app module exports a default router; this fixture owns the only browser history.
defaultRouter.history.destroy();
window.history.replaceState(null, '', '/documents/fixture-parent');
const router = createAppRouter({
  history: () => createBrowserHistory(),
  sessionAuth: { hasSession: async () => true, logout: async () => ({ remoteRevoked: true }) },
  documentApi: api,
  versionApi: versions,
});
let blockPopupNavigation = false;
let blockedPopups = 0;
router.history.block({
  enableBeforeUnload: false,
  blockerFn: () => {
    if (!blockPopupNavigation) return false;
    desktopClosed.textContent = `路由跳转已阻止 ${++blockedPopups} 次`;
    return true;
  },
});
const blockPopup = document.createElement('button');
blockPopup.textContent = '阻止路由跳转';
blockPopup.onclick = () => {
  blockPopupNavigation = true;
};
controls.append(blockPopup);
const popup = document.createElement('button');
popup.textContent = '模拟内部新窗口链接';
popup.onclick = () => {
  void desktop.navigate(async () => {
    void router.navigate({ href: '/documents/fixture-other?block=other-block' });
  });
};
controls.append(popup);
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
