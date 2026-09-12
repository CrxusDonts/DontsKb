import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SearchDialog } from '../../../src/features/search/search-dialog';
import { createRoot } from 'react-dom/client';
import { useRef, useState } from 'react';
import { BrandSelect } from '../../../src/ui/brand-select';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';
import '../../../src/features/editor/editor.css';
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const searchApi = {
  async searchDocuments(query: string) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    return {
      items: [
        {
          documentId: query,
          title: query,
          snippet: '搜索交互验证',
          sourceBlockId: null,
          matchedBy: 'title' as const,
          score: 1,
          updatedAt: '2026-09-09T00:00:00Z',
        },
      ],
      nextCursor: null,
    };
  },
};
function Fixture() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('alpha');
  const [opened, setOpened] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');
  return (
    <>
      <button onClick={() => setSearchOpen(true)}>打开搜索检查</button>
      <output aria-label="已打开页面">{opened}</output>
      <SearchDialog
        open={searchOpen}
        query={query}
        api={searchApi}
        onOpen={() => setSearchOpen(true)}
        onClose={() => setSearchOpen(false)}
        onQueryChange={setQuery}
        onOpenDocument={setOpened}
      />
      <div className="editor-toolbar-host is-loading" aria-label="加载中的编辑工具栏" />
      <button onClick={() => dialog.current?.showModal()}>打开筛选弹窗</button>
      <dialog ref={dialog} aria-label="筛选检查" style={{ padding: 32, background: 'var(--surface-raised)' }}>
        <BrandSelect aria-label="筛选范围" value={value} onValueChange={setValue}>
          <option value="">全部</option>
          <option value="recent">最近访问</option>
        </BrandSelect>
        <output>{value || '全部'}</output>
        <button onClick={() => dialog.current?.close()}>关闭</button>
      </dialog>
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <Fixture />
  </QueryClientProvider>,
);
