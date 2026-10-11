import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProviders } from '../../../src/app/providers';
import type { AssetApi } from '../../../src/features/assets/asset-api';
import { AssetContentProvider, createAssetContent } from '../../../src/features/assets/asset-content';
import { HtmlPageDialog } from '../../../src/features/html/html-page-dialog';
import { DocumentEditor } from '../../../src/features/editor/document-editor';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/workspace.css';
import '../../../src/styles/html.css';

const files = new Map<string, File>();
const contentClient = createAssetContent({
  fetch: async input => new Response(files.get(String(input).split('/').at(-2)!) ?? ''),
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});
function Fixture() {
  const [content, setContent] = useState<EditorDocument>(() => createEmptyDocument('initial-paragraph'));
  const [readonly, setReadonly] = useState(false);
  const [pending, setPending] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [savingPage, setSavingPage] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [savedParent, setSavedParent] = useState<string | null>(null);
  const pageApi = useMemo(() => {
    const receipts = new Map<string, string>();
    let failed = false;
    return {
      listDocumentTree: async () => [
        {
          id: 'fixture-parent',
          workspaceId: '10000000-0000-4000-8000-000000000002',
          title: '项目笔记',
          parentId: null,
          sortOrder: 'a',
          revision: 1,
        },
      ],
      createDocument: async (input: import('../../../src/features/documents/use-document').CreateDocumentInput) => {
        const operationId = input.operationId!;
        const id = receipts.get(operationId) ?? crypto.randomUUID();
        receipts.set(operationId, id);
        setPageCount(receipts.size);
        setSavedParent(input.parentId ?? null);
        if (!failed) {
          failed = true;
          throw new Error('模拟响应丢失');
        }
        return {
          id,
          workspaceId: '10000000-0000-4000-8000-000000000002',
          title: input.title,
          content: input.content,
          contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
          revision: 1,
          updatedAt: new Date().toISOString(),
        };
      },
    };
  }, []);
  const api = useMemo<AssetApi>(() => {
    let calls = 0;
    return {
      upload: async file => {
        calls++;
        setUploads(calls);
        const id = `00000000-0000-4000-8000-${String(calls).padStart(12, '0')}`;
        files.set(id, file);
        return {
          id,
          filename: file.name,
          mimeType: file.type,
          size: file.size,
          sha256: 'fixture',
          createdAt: new Date().toISOString(),
        };
      },
    };
  }, []);
  return (
    <AssetContentProvider value={contentClient}>
      <main style={{ maxWidth: 960, margin: 'auto', padding: 16 }}>
        <button onClick={() => setSavingPage(true)}>保存 HTML 页面</button>
        <output aria-label="保存位置">{savedParent ?? 'root'}</output>
        <output aria-label="页面数">{pageCount}</output>
        <output aria-label="创建页面">{created ?? ''}</output>
        {savingPage ? (
          <HtmlPageDialog
            workspaceId="10000000-0000-4000-8000-000000000002"
            api={pageApi}
            assetApi={api}
            onClose={() => setSavingPage(false)}
            onCreated={setCreated}
          />
        ) : null}
        <button onClick={() => setReadonly(value => !value)}>切换只读</button>
        <button
          onClick={() =>
            (document.documentElement.dataset.theme =
              document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
          }
        >
          切换主题
        </button>
        <output aria-label="正文快照">{JSON.stringify(content)}</output>
        <output aria-label="上传次数">{uploads}</output>
        <output aria-label="待保存">{String(pending)}</output>
        <DocumentEditor
          documentId="10000000-0000-4000-8000-000000000001"
          workspaceId="10000000-0000-4000-8000-000000000002"
          content={content}
          onChange={setContent}
          assetApi={api}
          editable={!readonly}
          onPendingUploadsChange={setPending}
        />
      </main>
    </AssetContentProvider>
  );
}
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <Fixture />
  </AppProviders>,
);
