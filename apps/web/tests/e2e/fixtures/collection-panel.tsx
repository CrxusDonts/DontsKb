import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProviders } from '../../../src/app/providers';
import { CollectionPanelPortal } from '../../../src/features/shell/collection-panel-slot';
import { WorkspaceShell } from '../../../src/features/workspace/workspace-shell';

function DetailForm({ onClose }: { onClose: () => void }) {
  const [note, setNote] = useState('');
  return (
    <div>
      <input autoFocus aria-label="收集面板草稿" value={note} onChange={event => setNote(event.target.value)} />
      <button onClick={onClose}>关闭收集详情</button>
    </div>
  );
}
function Fixture() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <WorkspaceShell
      contentLayout="collection"
      documentTitle="收集箱"
      editor={
        <>
          <button onClick={() => setOpen(true)}>打开收集详情</button>
          <CollectionPanelPortal request={open ? { label: '收集详情', onClose: close } : null}>
            <DetailForm onClose={close} />
          </CollectionPanelPortal>
        </>
      }
    />
  );
}
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <Fixture />
  </AppProviders>,
);
