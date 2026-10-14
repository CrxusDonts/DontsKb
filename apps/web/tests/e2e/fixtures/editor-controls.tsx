import { type EditorDocument, fromMarkdown } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
// Browser layout fixture: real components, in-memory content, no account or database.
import { createRoot } from 'react-dom/client';
import { AssetContentProvider } from '../../../src/features/assets/asset-content';
import { SessionBoundary } from '../../../src/features/auth/logout-button';
import type { DocumentApi } from '../../../src/features/documents/use-document';
import type { DocumentTagsApi } from '../../../src/features/documents/use-document-tags';
import { DocumentEditor } from '../../../src/features/editor/document-editor';
import type { WorkspaceExportApi } from '../../../src/features/exports/export-api';
import { ExportDialog } from '../../../src/features/exports/export-dialog';
import { DocumentWorkspaceHost, WorkspaceContent } from '../../../src/features/workspace/workspace-content';
import { WorkspaceShell } from '../../../src/features/workspace/workspace-shell';
import { configurePlatform, getPlatform } from '../../../src/platform/runtime';
import { blockStatesContent, fixtureAssetContent } from './editor-blocks';
import { editorStructureContent } from './editor-structure-content';
import { editorTypographyContent } from './editor-typography-content';
import { mermaidContent } from './mermaid-content';
import { nodesFidelityAssets, nodesFidelityContent } from './nodes-fidelity-content';
import { syntaxContent } from './syntax-content';
import '../../../src/styles/tailwind.css';
import '../../../src/features/editor/editor.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';

if (new URLSearchParams(location.search).has('mobile')) {
  configurePlatform({ ...getPlatform(), kind: 'mobile', apiOrigin: 'https://kb.example.test' });
  document.documentElement.dataset.platform = 'mobile';
}

const initialContent: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'first' }, content: [{ type: 'text', text: 'First paragraph' }] },
    { type: 'paragraph', attrs: { blockId: 'last' }, content: [{ type: 'text', text: 'Last paragraph' }] },
  ],
};
const writingContent: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'search-start' }, content: [{ type: 'text', text: 'alpha alpha' }] },
    {
      type: 'details',
      attrs: { blockId: 'fold' },
      content: [
        { type: 'detailsSummary', attrs: { blockId: 'summary' }, content: [{ type: 'text', text: '更多说明' }] },
        {
          type: 'detailsContent',
          attrs: { blockId: 'fold-content' },
          content: [
            {
              type: 'heading',
              attrs: { blockId: 'hidden-heading', level: 2 },
              content: [{ type: 'text', text: '折叠章节' }],
            },
            { type: 'paragraph', attrs: { blockId: 'hidden-text' }, content: [{ type: 'text', text: 'alpha inside' }] },
          ],
        },
      ],
    },
    { type: 'paragraph', attrs: { blockId: 'search-end' }, content: [{ type: 'text', text: 'End' }] },
  ],
};
const codeReadingContent: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'reading-start' }, content: [{ type: 'text', text: '代码阅读检查' }] },
    {
      type: 'codeBlock',
      attrs: { blockId: 'reading-code', language: 'typescript' },
      content: [
        {
          type: 'text',
          text: Array.from(
            { length: 24 },
            (_, index) =>
              `const item${index} = "A long value used to check wrapping without changing the original source text";`,
          ).join('\n'),
        },
      ],
    },
    { type: 'paragraph', attrs: { blockId: 'reading-end' }, content: [{ type: 'text', text: '代码之后' }] },
  ],
};
const columnsContent: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'columns',
      attrs: { blockId: 'columns-review', ratios: [50, 50] },
      content: [
        {
          type: 'column',
          attrs: { blockId: 'review-left' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'review-left-text' },
              content: [
                {
                  type: 'text',
                  text: '这里是第一栏的内容，用于检查选中文字时工具栏与块手柄的显示。继续编辑和调整布局。',
                },
              ],
            },
          ],
        },
        {
          type: 'column',
          attrs: { blockId: 'review-right' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'review-right-text' },
              content: [{ type: 'text', text: '右侧内容与左侧保持清楚的间距，可以拖动中间分隔线调整宽度。' }],
            },
          ],
        },
      ],
    },
  ],
};
const emptyContent: EditorDocument = { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'empty' } }] };
const tagsApi: DocumentTagsApi = {
  listWorkspaceTags: async () => [],
  listDocumentTags: async () => [],
  replaceDocumentTags: async () => [],
};
const unusedApiMethod = async (): Promise<never> => {
  throw new Error('Not used by the layout fixture');
};
const fixtureTitle = new URLSearchParams(location.search).has('fidelity')
  ? '块级编辑与知识结构'
  : new URLSearchParams(location.search).has('long-title')
    ? '测试长一些的页面名字与连续英文abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz'
    : '交互检查';
const treeApi: DocumentApi = {
  getDocument: unusedApiMethod,
  createDocument: unusedApiMethod,
  updateDocument: unusedApiMethod,
  moveDocument: unusedApiMethod,
  listBacklinks: async () => [],
  listDocumentTree: async () =>
    new URLSearchParams(location.search).has('deep-tree')
      ? Array.from({ length: 40 }, (_, index) => ({
          id: `tree-${index}`,
          title: `第 ${index + 1} 层页面的完整标题`,
          workspaceId: 'fixture-workspace',
          parentId: index > 0 && index < 9 ? `tree-${index - 1}` : null,
          revision: 1,
          sortOrder: String(index).padStart(2, '0'),
        }))
      : [
          {
            id: 'fixture',
            title: fixtureTitle,
            workspaceId: 'fixture-workspace',
            parentId: null,
            revision: 1,
            sortOrder: 'a',
          },
        ],
};
const exportApi: WorkspaceExportApi = {
  download: (_selection, signal) =>
    new Promise((_resolve, reject) => {
      document.documentElement.dataset.exportState = 'pending';
      const abort = () => {
        document.documentElement.dataset.exportState = 'aborted';
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    }),
};
function Fixture() {
  const parameters = new URLSearchParams(location.search);
  const exposesExportDialog = parameters.has('export-dialog');
  const [exportOpen, setExportOpen] = useState(false);
  const [targetBlockId, setTargetBlockId] = useState<string>();
  const [navigationToken, setNavigationToken] = useState(0);
  const [content, setContent] = useState(
    parameters.has('fidelity')
      ? {
          type: 'doc' as const,
          content: [...(editorStructureContent.content ?? []), ...(nodesFidelityContent.content ?? [])],
        }
      : parameters.has('typography')
        ? editorTypographyContent
        : parameters.has('columns')
          ? columnsContent
          : parameters.has('code-reading')
            ? codeReadingContent
            : parameters.has('writing')
              ? writingContent
              : parameters.has('outline')
                ? fromMarkdown('# 开始\n\n' + '正文内容\n\n'.repeat(35) + '## 目标章节\n\n' + '章节正文\n\n'.repeat(20))
                    .content
                : parameters.has('table')
                  ? fromMarkdown('| Name | Value |\n| --- | --- |\n| MinIO | S3 |').content
                  : parameters.has('syntax')
                    ? syntaxContent
                    : parameters.has('mermaid')
                      ? mermaidContent
                      : parameters.has('blocks')
                        ? blockStatesContent
                        : parameters.has('empty')
                          ? emptyContent
                          : initialContent,
  );
  const [title, setTitle] = useState(fixtureTitle);
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  const exposesViewMode = parameters.has('view-mode');
  const [viewMode, setViewMode] = useState<'browse' | 'edit'>(parameters.has('readonly') ? 'browse' : 'edit');
  const Surface = parameters.has('host') ? WorkspaceContent : WorkspaceShell;
  return (
    <>
      <Surface
        documentTitle={title}
        onDocumentTitleChange={value => {
          const changes = JSON.parse(document.documentElement.dataset.titleChanges ?? '[]') as string[];
          document.documentElement.dataset.titleChanges = JSON.stringify([...changes, value]);
          setTitle(value);
        }}
        viewMode={exposesViewMode ? viewMode : undefined}
        onViewModeChange={exposesViewMode ? setViewMode : undefined}
        onOpenDocument={(_documentId, blockId) => {
          setTargetBlockId(blockId);
          setNavigationToken(value => value + 1);
        }}
        currentDocumentId="fixture"
        tagsApi={tagsApi}
        api={treeApi}
        onCreatePage={parentId => setCreatedAt(parentId === null ? '工作区顶层' : '当前页面下')}
        editor={
          <AssetContentProvider value={parameters.has('fidelity') ? nodesFidelityAssets : fixtureAssetContent}>
            {createdAt ? <output aria-label="创建位置">{createdAt}</output> : null}
            <DocumentEditor
              targetBlockId={targetBlockId}
              blockNavigationToken={String(navigationToken)}
              workspaceId="fixture-workspace"
              documentId="fixture"
              content={content}
              onChange={setContent}
              editable={exposesViewMode ? viewMode === 'edit' : !parameters.has('readonly')}
            />
          </AssetContentProvider>
        }
        documentContent={content}
      />
      {exposesExportDialog ? (
        <button
          type="button"
          className="primary-button"
          style={{ position: 'fixed', right: 16, bottom: 16, zIndex: 20 }}
          onClick={() => setExportOpen(true)}
        >
          选择要导出的页面
        </button>
      ) : null}
      {exposesExportDialog && exportOpen ? (
        <ExportDialog
          api={exportApi}
          treeApi={treeApi}
          workspaceId="fixture-workspace"
          onClose={() => setExportOpen(false)}
        />
      ) : null}
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <SessionBoundary session={{ hasSession: async () => true, logout: async () => ({ remoteRevoked: true }) }}>
      {new URLSearchParams(location.search).has('host') ? (
        <DocumentWorkspaceHost>
          <Fixture />
        </DocumentWorkspaceHost>
      ) : (
        <Fixture />
      )}
    </SessionBoundary>
  </QueryClientProvider>,
);
