import { CaretLeft, CaretRight, Check, SidebarSimple } from '@phosphor-icons/react';
import { type ReactNode, useEffect, useState } from 'react';

import { ContextPanel } from './context-panel';
import { PageTree } from './page-tree';

interface WorkspaceShellProps {
  editor: ReactNode;
}

const pageTreePreferenceKey = 'dontskb:page-tree-collapsed';
const contextPanelPreferenceKey = 'dontskb:context-panel-collapsed';
const narrowViewportQuery = '(max-width: 719px)';

type MobilePanel = 'pages' | 'context' | null;

function readCollapsePreference(key: string) {
  return globalThis.localStorage?.getItem(key) === 'true';
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.(query);
    if (mediaQuery === undefined) {
      return undefined;
    }

    const updateMatches = () => setMatches(mediaQuery.matches);
    updateMatches();
    mediaQuery.addEventListener('change', updateMatches);

    return () => mediaQuery.removeEventListener('change', updateMatches);
  }, [query]);

  return matches;
}

export function WorkspaceShell({ editor }: WorkspaceShellProps) {
  const [pagesCollapsed, setPagesCollapsed] = useState(() => readCollapsePreference(pageTreePreferenceKey));
  const [contextCollapsed, setContextCollapsed] = useState(() => readCollapsePreference(contextPanelPreferenceKey));
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>(null);
  const isNarrowViewport = useMediaQuery(narrowViewportQuery);

  useEffect(() => {
    globalThis.localStorage?.setItem(pageTreePreferenceKey, String(pagesCollapsed));
  }, [pagesCollapsed]);

  useEffect(() => {
    globalThis.localStorage?.setItem(contextPanelPreferenceKey, String(contextCollapsed));
  }, [contextCollapsed]);

  useEffect(() => {
    if (!isNarrowViewport) {
      setMobilePanel(null);
    }
  }, [isNarrowViewport]);

  const pagesOpen = isNarrowViewport ? mobilePanel === 'pages' : !pagesCollapsed;
  const contextOpen = isNarrowViewport ? mobilePanel === 'context' : !contextCollapsed;

  const collapsePages = () => {
    if (isNarrowViewport) {
      setMobilePanel(null);
      return;
    }

    setPagesCollapsed(true);
  };

  const expandPages = () => {
    if (isNarrowViewport) {
      setMobilePanel('pages');
      return;
    }

    setPagesCollapsed(false);
  };

  const collapseContext = () => {
    if (isNarrowViewport) {
      setMobilePanel(null);
      return;
    }

    setContextCollapsed(true);
  };

  const expandContext = () => {
    if (isNarrowViewport) {
      setMobilePanel('context');
      return;
    }

    setContextCollapsed(false);
  };

  return (
    <div
      className={`workspace-shell${pagesCollapsed ? ' pages-collapsed' : ''}${contextCollapsed ? ' context-collapsed' : ''}`}
    >
      {pagesOpen ? (
        <PageTree onCollapse={collapsePages} />
      ) : (
        <button className="panel-reveal pages-reveal" type="button" aria-label="Expand pages" onClick={expandPages}>
          <SidebarSimple aria-hidden="true" size={18} />
        </button>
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

      {contextOpen ? (
        <ContextPanel onCollapse={collapseContext} />
      ) : (
        <button className="panel-reveal context-reveal" type="button" aria-label="Expand page context" onClick={expandContext}>
          <CaretLeft aria-hidden="true" size={18} weight="bold" />
        </button>
      )}
    </div>
  );
}
