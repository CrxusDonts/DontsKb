import { CaretLeft, CaretRight, Check, CloudSlash, SidebarSimple, SpinnerGap, Warning } from '@phosphor-icons/react';
import { type ReactNode, useEffect, useState } from 'react';

import type { SaveStatus } from '../documents/save-controller';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentApi } from '../documents/use-document';
import type { DocumentTagsApi } from '../documents/use-document-tags';

import { ContextPanel } from './context-panel';
import { PageTree } from './page-tree';

interface WorkspaceShellProps {
  editor: ReactNode;
  documentTitle?: string | undefined;
  saveStatus?: SaveStatus | undefined;
  onSaveStatusClick?: (() => void) | undefined;
  api?: DocumentApi | undefined;
  workspaceId?: string | undefined;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  backlinks?: BacklinksState | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
  onDocumentTitleChange?: ((title: string) => void) | undefined;
}

const pageTreePreferenceKey = 'dontskb:page-tree-collapsed';
const contextPanelPreferenceKey = 'dontskb:context-panel-collapsed';
const narrowViewportQuery = '(max-width: 719px)';
const mediumViewportQuery = '(min-width: 720px) and (max-width: 1439px)';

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

const saveStatusDetails = {
  saved: { label: '已保存', Icon: Check },
  dirty: { label: '保存中', Icon: SpinnerGap },
  saving: { label: '保存中', Icon: SpinnerGap },
  offline: { label: '离线', Icon: CloudSlash },
  conflict: { label: '冲突', Icon: Warning },
  'storage-error': { label: '本地保存失败', Icon: Warning },
} as const;

export function WorkspaceShell({
  editor,
  documentTitle = 'Today',
  saveStatus = 'saved',
  onSaveStatusClick,
  api,
  workspaceId,
  currentDocumentId,
  onOpenDocument,
  backlinks,
  tagsApi,
  onCreatePage,
  createPageBusy = false,
  onDocumentTitleChange,
}: WorkspaceShellProps) {
  const [pagesCollapsed, setPagesCollapsed] = useState(() => readCollapsePreference(pageTreePreferenceKey));
  const [contextCollapsed, setContextCollapsed] = useState(() => readCollapsePreference(contextPanelPreferenceKey));
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>(null);
  const [mediumContextOpen, setMediumContextOpen] = useState(false);
  const isNarrowViewport = useMediaQuery(narrowViewportQuery);
  const isMediumViewport = useMediaQuery(mediumViewportQuery);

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

  useEffect(() => {
    if (!isMediumViewport) {
      setMediumContextOpen(false);
    }
  }, [isMediumViewport]);

  const pagesOpen = isNarrowViewport ? mobilePanel === 'pages' : !pagesCollapsed;
  const contextOpen = isNarrowViewport
    ? mobilePanel === 'context'
    : isMediumViewport
      ? mediumContextOpen
      : !contextCollapsed;
  const { label: saveLabel, Icon: SaveIcon } = saveStatusDetails[saveStatus];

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
    if (isMediumViewport) {
      setMediumContextOpen(false);
      return;
    }

    setContextCollapsed(true);
  };

  const expandContext = () => {
    if (isNarrowViewport) {
      setMobilePanel('context');
      return;
    }
    if (isMediumViewport) {
      setMediumContextOpen(true);
      return;
    }

    setContextCollapsed(false);
  };

  return (
    <div
      className={`workspace-shell${pagesCollapsed ? ' pages-collapsed' : ''}${contextCollapsed ? ' context-collapsed' : ''}`}
    >
      {pagesOpen ? (
        <PageTree
          onCollapse={collapsePages}
          api={api}
          workspaceId={workspaceId}
          currentDocumentId={currentDocumentId}
          onOpenDocument={onOpenDocument}
          onCreatePage={onCreatePage}
          createPageBusy={createPageBusy}
        />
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
            <span>{documentTitle}</span>
          </div>
          <div className={`save-status save-status-${saveStatus}`} aria-label="Save status" aria-live="polite">
            {onSaveStatusClick === undefined ? (
              <>
                <SaveIcon aria-hidden="true" size={15} weight="bold" />
                <span>{saveLabel}</span>
              </>
            ) : (
              <button className="save-status-trigger" type="button" aria-label={saveLabel} onClick={onSaveStatusClick}>
                <SaveIcon aria-hidden="true" size={15} weight="bold" />
                <span>{saveLabel}</span>
              </button>
            )}
          </div>
        </header>

        <article className="writing-canvas">
          <div className="document-kicker">Private knowledge base</div>
          {onDocumentTitleChange === undefined ? (
            <h1>{documentTitle}</h1>
          ) : (
            <input
              className="document-title-input"
              type="text"
              aria-label="页面标题"
              value={documentTitle}
              onChange={(event) => onDocumentTitleChange(event.currentTarget.value)}
            />
          )}
          <p className="document-meta">A quiet place to collect what matters.</p>
          <div className="editor-slot">{editor}</div>
        </article>
      </main>

      {contextOpen ? (
        <ContextPanel
          onCollapse={collapseContext}
          documentId={currentDocumentId}
          backlinks={backlinks}
          tagsApi={tagsApi}
          onOpenDocument={onOpenDocument}
        />
      ) : (
        <button className="panel-reveal context-reveal" type="button" aria-label="Expand page context" onClick={expandContext}>
          <CaretLeft aria-hidden="true" size={18} weight="bold" />
        </button>
      )}
    </div>
  );
}
