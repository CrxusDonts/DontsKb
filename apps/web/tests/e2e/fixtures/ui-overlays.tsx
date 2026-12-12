import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DocumentSearchApi } from '../../../src/features/search/use-document-search';
import { CommandPalette } from '../../../src/features/shell/command-palette';
import { ChoiceSelect as Select } from '../../support/choice-select';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';
import '../../../src/features/editor/editor-content.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const searchApi: DocumentSearchApi = {
  async searchDocuments(query, _cursor, _signal, filters) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    return {
      items: [
        ...(filters?.scope === 'documents'
          ? []
          : [
              {
                type: 'capture' as const,
                captureId: 'fixture-capture',
                kind: 'link' as const,
                title: `一轮对话为什么有两次 ${query}？`,
                snippet: '把两次请求的日志放在一起，对照重试前后的事件顺序。',
                sourceUrl: 'https://example.test/article',
                matchedBy: 'title' as const,
                score: 2,
                updatedAt: '2026-09-09T00:00:00Z',
              },
            ]),
        ...(filters?.scope === 'captures'
          ? []
          : [
              {
                type: 'document' as const,
                documentId: query,
                title: 'Pi Agent 的对话循环',
                snippet: `追踪了一次请求从发出到返回的整个过程。工具执行完成后，会触发 ${query}，下一轮再读取工具返回的内容。`,
                sourceBlockId: 'event-loop',
                matchedBy: 'body' as const,
                score: 1,
                updatedAt: '2026-09-09T00:00:00Z',
              },
            ]),
      ],
      nextCursor: null,
    };
  },
};
function Fixture() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('turn_end');
  const [opened, setOpened] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');
  return (
    <>
      <button onClick={() => setSearchOpen(true)}>打开搜索检查</button>
      <output aria-label="已打开页面">{opened}</output>
      <CommandPalette
        open={searchOpen}
        query={query}
        searchApi={searchApi}
        onOpenChange={setSearchOpen}
        commands={[]}
        onQueryChange={setQuery}
        onOpenCapture={id => setOpened(`/captures/${id}`)}
        onOpenDocument={setOpened}
        onPeekDocument={(id, block) => setOpened(`preview/${id}/${block}`)}
        onCreatePageWithTitle={title => setOpened(`new/${title}`)}
      />
      <button onClick={() => dialog.current?.showModal()}>打开筛选弹窗</button>
      <dialog ref={dialog} aria-label="筛选检查" style={{ padding: 32, background: 'var(--kb-surface)' }}>
        <Select aria-label="筛选范围" value={value} onValueChange={setValue}>
          <option value="">全部</option>
          <option value="recent">最近访问</option>
        </Select>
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
