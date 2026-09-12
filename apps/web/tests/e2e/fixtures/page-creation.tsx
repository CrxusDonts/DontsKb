import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { createAppRouter } from '../../../src/app/app';
import type { DocumentApi, DocumentSnapshot } from '../../../src/features/documents/use-document';
import type { DocumentTreeItem } from '../../../src/features/workspace/document-tree';
import type { DocumentVersionApi } from '../../../src/features/documents/use-document-versions';
import '../../../src/styles/tailwind.css';
import '../../../src/features/editor/editor.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const sidebarMode = new URLSearchParams(location.search).has('sidebar');
const outlineMode = new URLSearchParams(location.search).has('outline');
const outlineContent: EditorDocument = {
  type: 'doc',
  content: Array.from({ length: 45 }, (_, index) => [
    {
      type: 'heading' as const,
      attrs: { blockId: `section-${index}`, level: 2 },
      content: [{ type: 'text' as const, text: `章节 ${index + 1}` }],
    },
    ...Array.from({ length: 6 }, (_, paragraph) => ({
      type: 'paragraph' as const,
      attrs: { blockId: `paragraph-${index}-${paragraph}` },
      content: [{ type: 'text' as const, text: '用于验证大纲定位、面板独立滚动和重复跳转的正文。' }],
    })),
  ]).flat(),
};
const parent: DocumentSnapshot = {
  id: 'fixture-parent',
  workspaceId: 'fixture-workspace',
  title: '原页面',
  revision: 1,
  updatedAt: new Date().toISOString(),
  contentSchemaVersion: 2,
  content: outlineMode ? outlineContent : createEmptyDocument('fixture-parent-block'),
};
if (sidebarMode) parent.title = '开始使用 DontsKb';
const documents = new Map([[parent.id, parent]]);
const tree: DocumentTreeItem[] = [{ ...parent, parentId: null, sortOrder: 'a' }];
if (new URLSearchParams(location.search).has('breadcrumbs')) {
  tree[0]!.parentId = 'ancestor-2';
  for (let index = 0; index < 3; index++) {
    const ancestor = { ...parent, id: `ancestor-${index}`, title: `上级页面 ${index + 1}` };
    documents.set(ancestor.id, ancestor);
    tree.push({ ...ancestor, parentId: index === 0 ? null : `ancestor-${index - 1}`, sortOrder: String(index) });
  }
}
if (sidebarMode) {
  const samples = [
    ['design', '产品与设计', null],
    ['workspace', '知识工作区', 'design'],
    ['navigation', '侧栏与导航', 'workspace'],
    ['spec', '页面树的交互与视觉设计规范', 'navigation'],
    ['editor', '编辑器体验', 'workspace'],
    ['references', '灵感与参考', 'design'],
    ['engineering', '工程笔记', null],
    ['reading', '阅读与摘录', null],
    ['unavailable', '加载失败的页面', null],
    ...Array.from({ length: 35 }, (_, index) => [`note-${index}`, `阅读笔记 ${index + 1}`, null]),
  ];
  for (const [id, title, parentId] of samples) {
    const document = { ...parent, id: id!, title: title!, content: createEmptyDocument(`${id}-block`) };
    documents.set(document.id, document);
    tree.push({ ...document, parentId: parentId ?? null, sortOrder: String(tree.length).padStart(3, '0') });
  }
}
let failCreate = new URLSearchParams(location.search).has('fail-create');
const api: DocumentApi = {
  getDocument: async id => {
    await delay(sidebarMode ? 900 : 600);
    if (id === 'unavailable') throw new Error('Simulated load failure');
    return documents.get(id)!;
  },
  createDocument: async input => {
    await delay(150);
    if (failCreate) {
      failCreate = false;
      throw new Error('Simulated create failure');
    }
    const document = { ...parent, ...input, id: crypto.randomUUID() };
    documents.set(document.id, document);
    tree.push({ ...document, parentId: input.parentId ?? null, sortOrder: String(tree.length) });
    return document;
  },
  listDocumentTree: async () => {
    document.documentElement.dataset.treeRequests = String(
      Number(document.documentElement.dataset.treeRequests ?? 0) + 1,
    );
    return [...tree];
  },
  listBacklinks: async () => [],
  updateDocument: async input => {
    const document = documents.get(input.documentId)!;
    documents.set(document.id, {
      ...document,
      content: input.content,
      title: input.title ?? document.title,
      revision: document.revision + 1,
    });
    return { revision: document.revision + 1 };
  },
  moveDocument: async input => {
    const item = tree.find(item => item.id === input.documentId)!;
    const document = documents.get(input.documentId)!;
    const siblings = tree
      .filter(candidate => candidate.parentId === input.targetParentId && candidate.id !== item.id)
      .sort((a, b) => (a.sortOrder < b.sortOrder ? -1 : 1));
    const before = siblings.findIndex(candidate => candidate.id === input.beforeDocumentId);
    siblings.splice(before < 0 ? siblings.length : before, 0, item);
    item.parentId = input.targetParentId;
    siblings.forEach((sibling, index) => {
      sibling.sortOrder = String(index).padStart(3, '0');
    });
    item.revision += 1;
    const moved = { ...document, ...item };
    documents.set(item.id, moved);
    return moved;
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
  checkpoint: async (documentId, revision) =>
    outlineMode
      ? new Promise<never>(() => undefined)
      : {
          id: crypto.randomUUID(),
          documentId,
          revision,
          contentSchemaVersion: 2,
          title: documents.get(documentId)!.title,
          actorId: 'fixture',
          source: 'web',
          reason: 'checkpoint',
          summary: '',
          createdAt: new Date().toISOString(),
        },
};
const router = createAppRouter({
  history: createMemoryHistory({ initialEntries: ['/documents/fixture-parent'] }),
  sessionAuth: { hasSession: async () => true },
  documentApi: api,
  versionApi: versions,
});
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
