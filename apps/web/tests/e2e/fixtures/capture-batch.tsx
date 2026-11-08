import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';
import '../../../src/features/captures/capture-workbench.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProviders } from '../../../src/app/providers';
import { CaptureBatchBar } from '../../../src/features/captures/capture-batch-bar';
import { CaptureBatchDialog } from '../../../src/features/captures/capture-batch-dialog';
import type { CaptureWorkflowApi, MergePreview } from '../../../src/features/captures/capture-workflow-api';
import { useCaptureBatch } from '../../../src/features/captures/use-capture-batch';
import { captureFixture } from '../../unit/features/captures/capture-fixture';

function Fixture() {
  const [selected, setSelected] = useState(() =>
    Array.from({ length: new URLSearchParams(location.search).has('limit') ? 50 : 2 }, (_, index) =>
      captureFixture({ id: `fixture-${index}`, displayTitle: `测试材料 ${index + 1}` }),
    ),
  );
  const [requests, setRequests] = useState<MergePreview[]>([]);
  const [attempt, setAttempt] = useState(0);
  const api: CaptureWorkflowApi = {
    pages: async () => [],
    batch: async input => ({ clientOperationId: input.clientOperationId, items: [] }),
    preview: async input => ({ ...input, digest: 'fixture-digest', markdown: '仅用于本地验证的只读预览' }),
    confirm: async preview => {
      setRequests(previous => [...previous, preview]);
      setAttempt(value => value + 1);
      if (!attempt) throw new Error('响应丢失');
      return { clientOperationId: preview.clientOperationId, documentId: 'fixture', webPath: '#result', items: [] };
    },
  };
  const batch = useCaptureBatch({ api, selected, onComplete: () => setSelected([]) });
  return (
    <main className="collection-canvas flex min-h-dvh flex-col bg-kb-surface">
      <div className="capture-workbench-container relative flex-1">
        <button onClick={() => batch.setMode('merge')}>整理测试材料</button>
        <CaptureBatchBar
          count={selected.length}
          archived={false}
          frozen={batch.frozen}
          append={false}
          onSelectLoaded={() => {}}
          onClear={() => setSelected([])}
          onMode={batch.setMode}
          onBatch={() => {}}
        />
        {batch.mode !== 'overview' && (
          <CaptureBatchDialog
            batch={batch}
            selected={selected}
            pages={[]}
            pagesLoading={false}
            onSelectionChange={ids => setSelected(selected.filter(item => ids.includes(item.id)))}
            onClose={batch.resetReview}
          />
        )}
        <output aria-label="确认请求记录">{JSON.stringify(requests)}</output>
      </div>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <Fixture />
  </AppProviders>,
);
