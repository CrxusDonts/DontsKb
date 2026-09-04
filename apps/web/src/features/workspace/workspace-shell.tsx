import { CaretLeft, CaretRight, Check, SidebarSimple } from '@phosphor-icons/react';
import { type ReactNode, useEffect, useState } from 'react';

import { ContextPanel } from './context-panel';
import { PageTree } from './page-tree';

interface WorkspaceShellProps {
  editor: ReactNode;
}

const pageTreePreferenceKey = 'dontskb:page-tree-collapsed';
const contextPanelPreferenceKey = 'dontskb:context-panel-collapsed';

function readCollapsePreference(key: string) {
  return globalThis.localStorage?.getItem(key) === 'true';
}

export function WorkspaceShell({ editor }: WorkspaceShellProps) {
  const [pagesCollapsed, setPagesCollapsed] = useState(() => readCollapsePreference(pageTreePreferenceKey));
  const [contextCollapsed, setContextCollapsed] = useState(() => readCollapsePreference(contextPanelPreferenceKey));

  useEffect(() => {
    globalThis.localStorage?.setItem(pageTreePreferenceKey, String(pagesCollapsed));
  }, [pagesCollapsed]);

  useEffect(() => {
    globalThis.localStorage?.setItem(contextPanelPreferenceKey, String(contextCollapsed));
  }, [contextCollapsed]);

  return (
    <div
      className={`workspace-shell${pagesCollapsed ? ' pages-collapsed' : ''}${contextCollapsed ? ' context-collapsed' : ''}`}
    >
      {pagesCollapsed ? (
        <button className="panel-reveal pages-reveal" type="button" aria-label="Expand pages" onClick={() => setPagesCollapsed(false)}>
          <SidebarSimple aria-hidden="true" size={18} />
        </button>
      ) : (
        <PageTree onCollapse={() => setPagesCollapsed(true)} />
      )}

      <main className="workspace-main">
        <header className="workspace-topbar">
          <div className="breadcrumbs" aria-label="Document location">
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <span>Today</span>
          </div>
          <div className="save-status" aria-label="Save status">
            <Check aria-hidden="true" size={15} weight="bold" />
            <span>Saved</span>
          </div>
        </header>

        <article className="writing-canvas">
          <div className="document-kicker">Private knowledge base</div>
          <h1>Today</h1>
          <p className="document-meta">A quiet place to collect what matters.</p>
          <div className="editor-slot">{editor}</div>
        </article>
      </main>

      {contextCollapsed ? (
        <button className="panel-reveal context-reveal" type="button" aria-label="Expand page context" onClick={() => setContextCollapsed(false)}>
          <CaretLeft aria-hidden="true" size={18} weight="bold" />
        </button>
      ) : (
        <ContextPanel onCollapse={() => setContextCollapsed(true)} />
      )}
    </div>
  );
}
