import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProviders } from '../../../src/app/providers';
import { type CaptureApi, type CaptureCard } from '../../../src/features/captures/capture-api';
import { CaptureWorkbench } from '../../../src/features/captures/capture-workbench';
import { AgentWorkspaceSheet } from '../../../src/features/personal-agent/agent-page-chrome';
import { AgentRenameDialog } from '../../../src/features/personal-agent/conversation/agent-rename-dialog';
import { TooltipProvider } from '../../../src/features/personal-agent/cuelark/tooltip';

const items: CaptureCard[] = Array.from({ length: 24 }, (_, i) => ({
  id: 'note-' + i,
  kind: 'note',
  rawText: '笔记 ' + i + '。这是一张用于观察转场的收集箱笔记。',
  title: '笔记 ' + i,
  displayTitle: '笔记 ' + i,
  sourceUrl: null,
  sourceHostname: null,
  pinned: false,
  archived: false,
  revision: 1,
  assets: [],
  tags: [],
  snapshot: null,
  enrichment: null,
  entryCount: 0,
  latestEntry: null,
  trashedAt: null,
  createdAt: '2026-09-13T00:00:00Z',
  updatedAt: '2026-09-13T00:00:00Z',
}));

const unavailable = async (): Promise<never> => {
  throw Error('只读动效夹具');
};
const api: CaptureApi = {
  create: unavailable,
  patch: unavailable,
  addTag: unavailable,
  removeTag: unavailable,
  addEntry: unavailable,
  updateEntry: unavailable,
  deleteEntry: unavailable,
  trash: unavailable,
  restore: unavailable,
  deletePermanently: unavailable,
  refreshSnapshot: unavailable,
  reEnrich: unavailable,
  promoteToDocument: unavailable,
  getStats: unavailable,
  list: async () => ({ items, nextCursor: null }),
  listTags: async () => [],
  get: async (id: string) => {
    const card = items.find(item => item.id === id)!;
    return { ...card, snapshot: null, entries: [] };
  },
};

function Fixture() {
  const [open, setOpen] = useState(false);
  const starter = useRef(undefined);
  return (
    <TooltipProvider>
      <div className="flex h-dvh flex-col">
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            助手工作区
          </button>
          <AgentRenameDialog title="会话" onSave={async () => {}} />
        </div>
        <CaptureWorkbench api={api} filters={{ view: 'all' }} onFiltersChange={() => {}} />
      </div>
      <AgentWorkspaceSheet
        open={open}
        activeTab="files"
        activeReviewProposalId={null}
        workspaceActionScope="fixture"
        workspaceStarterAfterClose={starter}
        onClose={() => setOpen(false)}
        onApplyStarter={() => {}}
      >
        <div>文件与终端</div>
      </AgentWorkspaceSheet>
    </TooltipProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <Fixture />
  </AppProviders>,
);
