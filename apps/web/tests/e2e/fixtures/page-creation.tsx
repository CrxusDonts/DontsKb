import {
  createEmptyDocument,
  type EditorDocument,
  extractInternalDocumentLinks,
  extractSearchBlocks,
} from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';
import { createAppRouter } from '../../../src/app/app';
import type { DocumentTreeItem } from '../../../src/features/documents/document-contract';
import type { DocumentVersionApi } from '../../../src/features/documents/history/use-document-versions';
import type { DocumentApi, DocumentSnapshot } from '../../../src/features/documents/use-document';
import '../../../src/styles/tailwind.css';
import '../../../src/features/editor/editor-content.css';
import '../../../src/styles/base.css';

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const sidebarMode = new URLSearchParams(location.search).has('sidebar');
const referencesMode = new URLSearchParams(location.search).has('references');
const outlineMode = new URLSearchParams(location.search).has('outline');
const paragraphText = '用于验证大纲定位、面板独立滚动和重复跳转的正文。'.repeat(
  new URLSearchParams(location.search).has('reading-motion') ? 8 : 1,
);
const longOutlineLabels = new URLSearchParams(location.search).has('outline-labels');
const outlineLabels = [
  'PiAgent：从最小编码循环到持久 Agent Harness 的实现与运行机制',
  '一、Pi 的定位：模型、Harness 与终端产品',
  '1.2 发布版本与运行接口',
];
const outlineContent: EditorDocument = {
  type: 'doc',
  content: Array.from({ length: 45 }, (_, index) => [
    {
      type: 'heading' as const,
      attrs: { blockId: `section-${index}`, level: longOutlineLabels && index < 3 ? index + 1 : 2 },
      content: [{ type: 'text' as const, text: (longOutlineLabels && outlineLabels[index]) || `章节 ${index + 1}` }],
    },
    ...Array.from({ length: new URLSearchParams(location.search).has('long-document') ? 11 : 6 }, (_, paragraph) => ({
      type: 'paragraph' as const,
      attrs: { blockId: `paragraph-${index}-${paragraph}` },
      content: [{ type: 'text' as const, text: paragraphText }],
    })),
  ]).flat(),
};
const parent: DocumentSnapshot = {
  id: 'fixture-parent',
  ownerId: 'fixture-workspace',
  title: '原页面',
  revision: 1,
  updatedAt: new Date().toISOString(),
  contentSchemaVersion: 10,
  content: outlineMode ? outlineContent : createEmptyDocument('fixture-parent-block'),
};
if (sidebarMode) parent.title = '开始使用 DontsApp';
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
if (referencesMode) {
  const targetId = '11111111-1111-4111-8111-111111111111';
  const incomingId = '22222222-2222-4222-8222-222222222222';
  parent.title = '知识架构';
  parent.content = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'first-reference' },
        content: [
          {
            type: 'text',
            text: '普通链接的引用上下文',
            marks: [{ type: 'link', attrs: { href: `${location.origin}/documents/${targetId}` } }],
          },
        ],
      },
      ...Array.from({ length: 32 }, (_, index) => ({
        type: 'paragraph' as const,
        attrs: { blockId: `spacer-${index}` },
        content: [{ type: 'text' as const, text: `正文段落 ${index + 1}：页面引用与反向链接应当分别展示。` }],
      })),
      {
        type: 'paragraph',
        attrs: { blockId: 'second-reference' },
        content: [
          { type: 'internalLink', attrs: { targetDocumentId: targetId, targetBlockId: null, label: '工具协议' } },
        ],
      },
    ],
  };
  tree[0]!.title = parent.title;
  for (const [id, title] of [
    [targetId, '工具协议'],
    [incomingId, '设计笔记'],
  ] as const) {
    const item = { ...parent, id, title, content: createEmptyDocument(`${id}-body`) };
    documents.set(id, item);
    tree.push({ ...item, parentId: null, sortOrder: String(tree.length) });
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
  listBacklinks: async id => {
    if (!referencesMode) return [];
    if (id === parent.id)
      return [
        {
          sourceDocumentId: '22222222-2222-4222-8222-222222222222',
          sourceTitle: '设计笔记',
          sourceBlockId: 'incoming-one',
          targetBlockId: null,
          sourceExcerpt: '这份设计引用了知识架构。',
        },
        {
          sourceDocumentId: '22222222-2222-4222-8222-222222222222',
          sourceTitle: '设计笔记',
          sourceBlockId: 'incoming-two',
          targetBlockId: null,
          sourceExcerpt: '同一页面还有第二处引用。',
        },
      ];
    return [...documents.values()].flatMap(source => {
      const excerpts = new Map(extractSearchBlocks(source.content).map(block => [block.blockId, block.text]));
      return extractInternalDocumentLinks(source.content, { appOrigin: location.origin })
        .filter(link => link.targetDocumentId === id)
        .map(link => ({
          sourceDocumentId: source.id,
          sourceTitle: source.title,
          sourceBlockId: link.sourceBlockId,
          targetBlockId: link.targetBlockId,
          sourceExcerpt: excerpts.get(link.sourceBlockId) ?? '',
        }));
    });
  },
  updateDocument: async input => {
    if (new URLSearchParams(location.search).has('hold-save')) {
      await new Promise<void>(resolve =>
        window.addEventListener('fixture:release-save', () => resolve(), { once: true }),
      );
    }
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
    const moved = { ...document, ...item };
    documents.set(item.id, moved);
    return [...tree];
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
    if (outlineMode) return new Promise<never>(() => undefined);
    const now = new Date().toISOString();
    return {
      documentId,
      revision,
      contentSchemaVersion: 4,
      title: documents.get(documentId)!.title,
      savedAt: now,
      checkpointedAt: now,
      summary: '',
    };
  },
};
const router = createAppRouter({
  history: createMemoryHistory({
    initialEntries: [new URLSearchParams(location.search).has('home') ? '/' : '/documents/fixture-parent'],
  }),
  sessionAuth: { hasSession: async () => true },
  documentApi: api,
  versionApi: versions,
});
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
