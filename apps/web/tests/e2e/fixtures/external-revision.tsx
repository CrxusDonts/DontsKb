import '../../../src/styles/tailwind.css';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserHistory, RouterProvider } from '@tanstack/react-router';
import { createEmptyDocument } from '@dontskb/editor';
import { createAppRouter, router as defaultRouter } from '../../../src/app/app';
import { DocumentConflictError } from '../../../src/features/documents/editing/save-controller';
import type { DocumentApi, DocumentSnapshot } from '../../../src/features/documents/use-document';
import type { DocumentTreeItem } from '../../../src/features/workspace/tree/document-tree';
import type { DocumentVersionApi } from '../../../src/features/documents/history/use-document-versions';
import '../../../src/features/editor/editor-content.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const controls = document.getElementById('controls')!;
const button = document.createElement('button');
button.textContent = '外部修改并刷新';
button.onclick = () => {
  const current = documents.get(parent.id)!;
  documents.set(parent.id, {
    ...current,
    title: '外部标题',
    revision: current.revision + 1,
    content: {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'external-block' }, content: [{ type: 'text', text: '外部正文' }] },
      ],
    },
  });
  void queryClient.invalidateQueries({ queryKey: ['document', parent.id] });
};
controls.append(button);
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
    const document = { ...parent, ...input, id: crypto.randomUUID() };
    documents.set(document.id, document);
    tree.push({ ...document, parentId: input.parentId ?? null, sortOrder: String(tree.length) });
    return document;
  },
  listDocumentTree: async () => [...tree],
  listBacklinks: async () => [],
  updateDocument: async input => {
    const document = documents.get(input.documentId)!;
    if (input.baseRevision !== document.revision) throw new DocumentConflictError();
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
  checkpoint: async (documentId, revision) => ({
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
  }),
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
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
