// Isolated UI fixture; every read/write below stays in memory.
import { CURRENT_CONTENT_SCHEMA_VERSION, fromMarkdown } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConflictDialog } from '../../../src/features/documents/conflict-dialog';
import { RecoveryComparison } from '../../../src/features/documents/recovery-comparison';
import type {
  DocumentVersionApi,
  DocumentVersionSnapshot,
} from '../../../src/features/documents/use-document-versions';
import { VersionHistory } from '../../../src/features/documents/version-history';
import { CommandPalette } from '../../../src/features/shell/command-palette';
import { TrashDialog, type TrashDialogApi } from '../../../src/features/trash/trash-dialog';
import { Button } from '@dontskb/ui/kit/button';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';
import '../../../src/features/editor/editor.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
function reviewContent(markdown: string) {
  const content = fromMarkdown(markdown).content;
  return {
    ...content,
    content: (content.content ?? []).map((block, index) => ({
      ...block,
      attrs: { ...block.attrs, blockId: `review-${index}` },
    })),
  };
}
const target: DocumentVersionSnapshot = {
  id: 'v1',
  documentId: 'doc',
  revision: 12,
  contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
  title: '让知识进入后续的工作',
  actorId: 'fixture',
  source: 'web',
  reason: 'checkpoint',
  summary: new URLSearchParams(location.search).has('long-version')
    ? '保留完整版本摘要以识别历史内容，核对长标题和长段落在手机菜单中的换行与选择行为'
    : '补充知识整理的流程',
  createdAt: '2026-10-10T04:00:00Z',
  content: reviewContent('## 从材料开始\n\n先保存来源，再写下判断。\n\n## 保留线索\n\n为后续工作留下可查证的记录。'),
};
let versionReads = 0;
let refreshWaiting = false;
let releaseRefresh = () => {};
Object.defineProperty(window, 'reviewFixtureAudit', { get: () => ({ refreshWaiting, releaseRefresh }) });
const versions: DocumentVersionApi = {
  list: async () => {
    versionReads++;
    if (new URLSearchParams(location.search).has('slow-refresh') && versionReads > 1) {
      refreshWaiting = true;
      await new Promise<void>(resolve => {
        releaseRefresh = resolve;
      });
      refreshWaiting = false;
    }
    return { items: [target], nextCursor: null };
  },
  get: async () => target,
  checkpoint: async () => target,
  restore: async () => {
    throw new Error('Fixture uses onRestore callback only');
  },
};
let trashed = [
  {
    id: 'deleted',
    workspaceId: 'fixture',
    title: '未整理的知识材料',
    parentId: null,
    sortOrder: 'a',
    manualSortOrder: false,
    revision: 3,
    status: 'trashed' as const,
    updatedAt: '2026-10-10T04:00:00Z',
    trashedAt: '2026-10-10T04:00:00Z',
  },
];
const trash: TrashDialogApi = {
  list: async () => ({ items: trashed, total: trashed.length, page: 1, pageSize: 50 }),
  restore: async (id, revision) => {
    if (id !== 'deleted' || revision !== 3) throw new Error('Wrong revision');
    trashed = [];
    return { revision: 4 };
  },
};
function Fixture() {
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('知识');
  const [result, setResult] = useState('');
  const view = new URLSearchParams(location.search).get('view') ?? 'history';
  return (
    <main style={{ maxWidth: 720, margin: '40px auto', padding: 24 }}>
      <Button onClick={() => setOpen(true)}>打开</Button>
      <p role="status">{result}</p>
      {view === 'conflict' && open ? (
        <ConflictDialog
          comparison={
            <RecoveryComparison
              local={{ ...target, updatedAt: '2026-10-10T05:00:00Z' }}
              server={{
                title: '让知识持续推动工作',
                content: reviewContent('## 从材料开始\n\n保存来源并整理证据，让判断可以复用。'),
                updatedAt: '2026-10-10T04:30:00Z',
              }}
            />
          }
          onKeepCopy={() => {
            setResult('本机修改已另存');
            setOpen(false);
          }}
          onUseServer={() => {
            setResult('已使用服务器版本');
            setOpen(false);
          }}
          onLater={() => setOpen(false)}
        />
      ) : view === 'history' ? (
        <VersionHistory
          documentId="doc"
          currentSnapshot={{
            title: '让知识持续推动工作',
            content: reviewContent(
              '## 从材料开始\n\n保存来源并整理证据，让判断可以复用。\n\n## 保留线索\n\n为后续工作留下可查证的记录。',
            ),
          }}
          api={versions}
          onCheckpoint={async () => setResult('检查点已创建')}
          onRestore={async id => {
            if (id !== 'v1') throw new Error('Wrong version');
            setResult('已恢复修订12');
          }}
        />
      ) : view === 'trash' ? (
        <TrashDialog
          open={open}
          api={trash}
          captureApi={{
            list: async () => ({ items: [], nextCursor: null }),
            restore: async () => {
              throw new Error('Unused');
            },
          }}
          onClose={() => setOpen(false)}
        />
      ) : (
        <CommandPalette
          open={open}
          query={query}
          onQueryChange={setQuery}
          onOpenChange={setOpen}
          commands={[]}
          onOpenDocument={async id => {
            setResult(`已打开${id}`);
            setOpen(false);
          }}
          searchApi={{
            searchDocuments: async () => ({
              items: [
                {
                  type: 'document',
                  documentId: 'knowledge',
                  title: '让知识进入后续的工作',
                  snippet: '将零散材料整理为可引用的知识，保留来源与版本。',
                  sourceBlockId: null,
                  matchedBy: 'body',
                  score: 1,
                  updatedAt: '2026-10-10T04:00:00Z',
                },
              ],
              nextCursor: null,
            }),
          }}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <Fixture />
  </QueryClientProvider>,
);
