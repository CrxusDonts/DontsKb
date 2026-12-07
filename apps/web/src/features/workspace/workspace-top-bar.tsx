import type { EditorDocument } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { Ellipsis, Maximize2, PanelRight } from 'lucide-react';
import { lazy, type ReactNode, type RefObject, Suspense, useEffect, useRef } from 'react';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import type { DocumentApi } from '../documents/use-document';
import type { ToolbarBinding } from '../editor/toolbars/format-toolbar';
import { FavoriteButton } from '../navigation/favorite-pages';
import type { ShellLayoutAction } from '../shell/shell-layout-state';
import { TopBar } from '../shell/top-bar';
import { DocumentBreadcrumbs } from './navigation/document-breadcrumbs';

const DocumentPageMoreMenu = lazy(() =>
  import('./document-page-more-menu').then(m => ({ default: m.DocumentPageMoreMenu })),
);

function PopoverLazyFocus({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const popover = ref.current?.closest<HTMLElement>('[data-slot="popover-content"]');
    if (popover && document.activeElement === popover) {
      popover
        .querySelector<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
        )
        ?.focus({ preventScroll: true });
    }
  }, []);
  return <div ref={ref}>{children}</div>;
}

export function WorkspaceTopBar({
  contentLayout,
  documentLayout,
  topBarScrolled,
  api,
  htmlDocumentApi,
  accountScope,
  currentDocumentId,
  documentTitle,
  collectionTitle,
  documentLoading,
  documentContent,
  hasDocumentContent,
  saveState,
  focusMode,
  contextOpen,
  agentTrigger,
  moreOpen,
  onMoreOpenChange,
  moreTrigger,
  moreFocusTransfer,
  toolbarBinding,
  onOpenFromPanel,
  onMoveDocument,
  onHistory,
  onExport,
  onShortcuts,
  closeMore,
  setPageActionContainer,
  setTopBarActionContainer,
  setTrashActionContainer,
  dispatch,
}: {
  contentLayout: string;
  documentLayout: boolean;
  topBarScrolled: boolean;
  api?: DocumentApi | undefined;
  htmlDocumentApi: DocumentApi;
  accountScope?: string | undefined;
  currentDocumentId?: string | undefined;
  documentTitle: string;
  collectionTitle: string;
  documentLoading: boolean;
  documentContent?: EditorDocument | undefined;
  hasDocumentContent?: boolean | undefined;
  saveState: ReactNode;
  focusMode: boolean;
  contextOpen: boolean;
  agentTrigger: ReactNode;
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  moreTrigger: RefObject<HTMLButtonElement | null>;
  moreFocusTransfer: RefObject<boolean>;
  toolbarBinding: ToolbarBinding | null;
  onOpenFromPanel?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
  onHistory: () => void;
  onExport: () => void;
  onShortcuts: () => void;
  closeMore: (transferFocus?: boolean) => void;
  setPageActionContainer: (el: HTMLDivElement | null) => void;
  setTopBarActionContainer?: ((el: HTMLDivElement | null) => void) | undefined;
  setTrashActionContainer: (el: HTMLDivElement | null) => void;
  dispatch: (action: ShellLayoutAction) => void;
}) {
  return (
    <TopBar
      seamlessAtTop={documentLayout || contentLayout === 'home'}
      hideTitleAtTop={contentLayout === 'home'}
      scrolled={topBarScrolled}
      title={
        documentLayout ? (
          <div className="flex min-w-0 items-center gap-0.5 text-kb-fg sm:gap-1">
            <DocumentBreadcrumbs
              api={api}
              currentId={currentDocumentId}
              workspaceId={accountScope}
              onOpen={onOpenFromPanel}
            />
            <span className="min-w-0 flex-1 truncate font-medium">{documentTitle || '未命名页面'}</span>
          </div>
        ) : contentLayout === 'home' ? (
          '首页'
        ) : contentLayout === 'all-docs' ? (
          '全部文档'
        ) : contentLayout === 'collection' ? (
          collectionTitle
        ) : (
          documentTitle || ''
        )
      }
      status={documentLayout && !documentLoading ? saveState : undefined}
      actions={
        documentLayout ? (
          <>
            {accountScope &&
              currentDocumentId &&
              (documentLoading || (hasDocumentContent ?? documentContent !== undefined)) && (
                <div className="hidden md:block">
                  <FavoriteButton
                    workspaceId={accountScope}
                    documentId={currentDocumentId}
                    disabled={documentLoading}
                  />
                </div>
              )}
            {setTopBarActionContainer && (
              <div ref={setTopBarActionContainer} className="hidden items-center gap-1 md:flex" />
            )}
            <div className="hidden md:block">
              <Tooltip content="专注模式" shortcut="⌘⇧F">
                <IconButton
                  variant="glass"
                  size="lg"
                  className="size-9"
                  label="进入专注模式"
                  icon={<Maximize2 size={17} aria-hidden="true" />}
                  aria-pressed={focusMode}
                  onClick={() => dispatch({ type: 'toggleFocusMode' })}
                />
              </Tooltip>
            </div>
            {agentTrigger}
            <div className="hidden md:block">
              <Tooltip content="详情" shortcut="⌘⇧I">
                <IconButton
                  variant="glass"
                  size="lg"
                  label={contextOpen ? '收起页面详情' : '展开页面详情'}
                  icon={<PanelRight size={17} aria-hidden="true" />}
                  aria-expanded={contextOpen}
                  className={cn('size-9', contextOpen && 'text-kb-amber')}
                  onClick={() => dispatch({ type: 'togglePanel', panel: 'details' })}
                />
              </Tooltip>
            </div>
            <Popover
              modal
              open={moreOpen}
              onOpenChange={open => {
                if (!toolbarBinding?.isComposing()) onMoreOpenChange(open);
              }}
            >
              <PopoverTrigger asChild>
                <IconButton
                  ref={moreTrigger}
                  variant="glass"
                  size="lg"
                  className="size-9 max-md:size-11"
                  label="更多页面操作"
                  icon={<Ellipsis size={18} aria-hidden="true" />}
                  disabled={documentLoading}
                />
              </PopoverTrigger>
              <PopoverContent
                aria-label="更多页面操作"
                align="end"
                className="w-60 p-1.5"
                onKeyDownCapture={event => {
                  if (isImeComposing(event) || toolbarBinding?.isComposing()) {
                    event.preventDefault();
                    event.stopPropagation();
                  }
                }}
                onCloseAutoFocus={event => {
                  if (moreFocusTransfer.current) {
                    event.preventDefault();
                    moreFocusTransfer.current = false;
                  }
                }}
                onEscapeKeyDown={event => {
                  if (
                    isImeComposing(event) ||
                    (event.target instanceof Element &&
                      event.target.closest('[role="dialog"]')?.getAttribute('data-slot') !== 'popover-content')
                  )
                    event.preventDefault();
                }}
              >
                <Suspense fallback={<LoadingPlaceholder compact label="正在打开页面操作…" />}>
                  <PopoverLazyFocus>
                    <DocumentPageMoreMenu
                      documentId={currentDocumentId}
                      api={htmlDocumentApi}
                      workspaceId={accountScope}
                      onMoveDocument={onMoveDocument}
                      binding={toolbarBinding}
                      onHistory={onHistory}
                      onExport={onExport}
                      onShortcuts={onShortcuts}
                      close={closeMore}
                      publishContainer={setPageActionContainer}
                      trashContainer={setTrashActionContainer}
                      mobileActions={
                        <div className="flex items-center gap-2 md:hidden">
                          {accountScope && currentDocumentId && (
                            <FavoriteButton
                              workspaceId={accountScope}
                              documentId={currentDocumentId}
                              disabled={documentLoading}
                            />
                          )}
                          <IconButton
                            label="页面详情"
                            icon={<PanelRight size={17} aria-hidden="true" />}
                            onClick={() => {
                              moreFocusTransfer.current = true;
                              onMoreOpenChange(false);
                              dispatch({ type: 'togglePanel', panel: 'details' });
                            }}
                          />
                        </div>
                      }
                    />
                  </PopoverLazyFocus>
                </Suspense>
              </PopoverContent>
            </Popover>
          </>
        ) : contentLayout === 'home' || contentLayout === 'all-docs' || contentLayout === 'collection' ? (
          agentTrigger
        ) : undefined
      }
    />
  );
}
