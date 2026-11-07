// Isolated navigation presentation: in-memory snapshots, no account or database.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DocumentApi, DocumentSnapshot } from '../../../src/features/documents/use-document';
import type { DocumentTreeItem } from '../../../src/features/workspace/document-tree';
import { PageTree } from '../../../src/features/workspace/page-tree';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';

const items: DocumentTreeItem[] = Array.from({ length: 90 }, (_, index) => ({
  id: `page-${index}`,
  workspaceId: 'fixture',
  title: `页面 ${index}`,
  parentId: null,
  sortOrder: String(index).padStart(4, '0'),
  manualSortOrder: true,
  revision: 1,
}));
items.push({
  id: 'parent',
  workspaceId: 'fixture',
  title: '末尾目录',
  parentId: null,
  sortOrder: '9998',
  manualSortOrder: true,
  revision: 1,
});
items.push({
  id: 'target',
  workspaceId: 'fixture',
  title: '未命名页面',
  parentId: 'parent',
  sortOrder: '9999',
  revision: 1,
});
const snapshot: DocumentSnapshot = {
  id: 'target',
  workspaceId: 'fixture',
  title: '未命名页面',
  revision: 1,
  updatedAt: '2026-10-06T00:00:00Z',
  contentSchemaVersion: 2,
  content: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'first' },
        content: [{ type: 'text', text: '缓存的新页面首句。后续内容。' }],
      },
    ],
  },
};
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
client.setQueryData(['document', 'target'], snapshot);
const api: DocumentApi = {
  listDocumentTree: async () => items,
  getDocument: async () => {
    throw new Error('Navigation must not request content');
  },
  createDocument: async () => snapshot,
  updateDocument: async () => ({ revision: 2 }),
  moveDocument: async () =>
    items.map(item => (item.id === snapshot.id ? { ...item, parentId: 'parent', sortOrder: '9999' } : item)),
  listBacklinks: async () => [],
};
function Fixture() {
  const [current, setCurrent] = useState('page-0');
  const editor = useRef<HTMLTextAreaElement>(null);
  return (
    <div style={{ display: 'flex', height: '100dvh', overflow: 'hidden' }}>
      <div style={{ width: 280, flexShrink: 0 }}>
        <PageTree
          api={api}
          workspaceId="fixture"
          currentDocumentId={current}
          onCollapse={() => {}}
          onOpenDocument={setCurrent}
        />
      </div>
      <main style={{ padding: 32, minWidth: 0 }}>
        <button
          type="button"
          onClick={() => {
            editor.current?.focus();
            setCurrent('target');
          }}
        >
          定位新页面
        </button>
        <textarea
          ref={editor}
          aria-label="正文编辑区"
          style={{ display: 'block', marginTop: 24, width: 300, height: 200 }}
        />
        <p>正式标题：{snapshot.title}</p>
      </main>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <Fixture />
  </QueryClientProvider>,
);
