import { Button } from '@dontskb/ui/kit/button';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ToastNotice } from '../../../src/ui/toast-notice';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';

function Fixture() {
  const [visible, setVisible] = useState(true);
  const [undone, setUndone] = useState(false);
  return (
    <main className="min-h-dvh bg-kb-surface p-8 text-kb-fg">
      <input aria-label="写作焦点" autoFocus />
      {visible && (
        <ToastNotice
          onDismiss={() => setVisible(false)}
          action={
            <Button variant="ghost" onClick={() => setUndone(true)}>
              撤销移入回收站
            </Button>
          }
        >
          <span data-capture-undo>{undone ? '已恢复' : '已移入回收站'}</span>
        </ToastNotice>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
