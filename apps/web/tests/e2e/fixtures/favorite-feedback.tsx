// In-memory fixture: no real accounts, database or API transport.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReferencesPanel } from '../../../src/features/documents/references-panel';
import { ExportDialog } from '../../../src/features/exports/export-dialog';
import { FavoriteButton } from '../../../src/features/navigation/favorite-pages';
import { FavoriteUndoNotice } from '../../../src/features/navigation/favorite-undo-notice';
import type { NavigationApi } from '../../../src/features/navigation/use-document-navigation';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';

let favorite = true;
let failRestore = false;
const navigationApi: NavigationApi = {
  list: async () => ({
    favorites: favorite ? [{ documentId: 'page', title: '收藏页', updatedAt: '2026-10-06T00:00:00Z' }] : [],
    recent: [],
  }),
  favorite: async (_id, next) => {
    await new Promise(resolve => setTimeout(resolve, 60));
    if (next && failRestore) {
      failRestore = false;
      throw new Error('offline');
    }
    favorite = next;
  },
  visit: async () => {},
};
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
function Fixture() {
  const [showExport, setShowExport] = useState(false);
  return (
    <main className="min-h-dvh bg-surface p-10 text-foreground">
      <div className="flex items-center gap-3">
        <h1 className="text-xl">收藏页</h1>
        <FavoriteButton documentId="page" workspaceId="fixture" api={navigationApi} />
      </div>
      <textarea
        aria-label="正文编辑区"
        className="w-full max-w-xl rounded-lg border border-subtle bg-raised p-4"
        defaultValue="撤销收藏不会移动写作焦点。"
      />
      <div className="my-8 flex gap-4">
        <button
          type="button"
          onClick={() => {
            failRestore = true;
          }}
        >
          下一次撤销失败
        </button>
        <button type="button" onClick={() => setShowExport(true)}>
          打开空导出
        </button>
      </div>
      <ReferencesPanel />
      <FavoriteUndoNotice />
      {showExport ? (
        <ExportDialog
          workspaceId="fixture"
          treeApi={{ listDocumentTree: async () => [] }}
          onClose={() => setShowExport(false)}
        />
      ) : null}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <Fixture />
  </QueryClientProvider>,
);
