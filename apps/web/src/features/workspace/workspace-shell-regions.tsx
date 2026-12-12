import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Minimize2 } from 'lucide-react';
import { type ComponentProps, lazy, type ReactNode, type RefObject, Suspense } from 'react';
import type { ReadingFontPreference, ReadingWidthPreference } from '../../app/reading-preference';
import type { ThemePreference } from '../../app/theme';
import type { SaveStatus } from '../documents/editing/save-controller';
import type { DocumentTagsApi } from '../documents/tags/use-document-tags';
import type { DocumentApi } from '../documents/use-document';
import { type AskAgentAction, AskAgentContext } from '../editor/selection/ask-agent-context';
import type { ToolbarBinding } from '../editor/toolbars/format-toolbar';
import type { PaletteCommand } from '../shell/command-palette';
import { ShellAccountMenu } from '../shell/shared-shell';
import { shellCommands } from '../shell/shell-commands';
import type { ShellLayoutAction } from '../shell/shell-layout-state';
import { type ShellArea, Sidebar } from '../shell/sidebar';
import { DocumentTitleInput } from './document-title-input';
import type { ContextTab } from './panels/context-panel';
import { useWorkspaceLiveContent, type WorkspaceDocumentContent } from './workspace-live-content';

const ReferencesSummary = lazy(() =>
  import('../documents/references/references-summary').then(m => ({ default: m.ReferencesSummary })),
);
function WorkspaceReferencesSummary(props: ComponentProps<typeof ReferencesSummary>) {
  const live = useWorkspaceLiveContent(props.documentId);
  return (
    <ReferencesSummary
      {...props}
      content={live?.documentContent ?? props.content}
      targets={live?.referenceTargets ?? props.targets}
      backlinks={live?.backlinks ?? props.backlinks}
    />
  );
}

const FloatingEdgeToc = lazy(() => import('./panels/floating-edge-toc').then(m => ({ default: m.FloatingEdgeToc })));
const KnowledgeSidebar = lazy(() => import('../shell/knowledge-sidebar').then(m => ({ default: m.KnowledgeSidebar })));

export function buildWorkspacePaletteCommands({
  createHtml,
  onCreatePage,
  beforeWorkspaceNavigation,
  onOpenImport,
  navigate,
  settingsHref,
  theme,
  changeTheme,
  openTrash,
  openShortcuts,
}: {
  createHtml?: (() => void) | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  beforeWorkspaceNavigation?: (() => Promise<boolean>) | undefined;
  onOpenImport: () => void;
  navigate: (href: string) => Promise<boolean>;
  settingsHref: string;
  theme: ThemePreference;
  changeTheme: (theme: ThemePreference) => void;
  openTrash: () => void;
  openShortcuts: () => void;
}): PaletteCommand[] {
  return [
    ...(createHtml ? [{ id: 'open-html', label: '打开 HTML 文件', group: '创建' as const, run: createHtml }] : []),
    ...(onCreatePage
      ? [{ id: 'create', label: '新建页面', group: '创建' as const, shortcut: '⌘⌥N', run: () => onCreatePage(null) }]
      : []),
    {
      id: 'import',
      label: '导入 Markdown',
      group: '创建',
      run: () => {
        void (async () => {
          if (!beforeWorkspaceNavigation || (await beforeWorkspaceNavigation())) onOpenImport();
        })();
      },
    },
    {
      id: 'all-docs',
      label: '全部文档',
      group: '前往',
      keywords: ['文档列表', '标签', 'all docs'],
      run: () => {
        void navigate('/all-docs');
      },
    },
    ...shellCommands({
      settingsHref,
      theme,
      changeTheme,
      navigate: href => {
        void navigate(href);
      },
      openTrash,
      openShortcuts,
    }),
  ];
}

export function WorkspaceSidebarSlot({
  activeArea,
  contentLayout,
  documentTitle,
  settingsHref,
  sidebarContext,
  activeTag,
  tagsApi,
  api,
  accountScope,
  currentDocumentId,
  onOpenFromPanel,
  onMoveDocument,
  onCreatePage,
  createPageBusy,
  createPageError,
  navigate,
  openSearch,
  openQuickCapture,
  openSettings,
  openTrash,
  openShortcuts,
  dispatch,
}: {
  activeArea: ShellArea;
  contentLayout: string;
  documentTitle: string;
  settingsHref: string;
  sidebarContext?: ReactNode | ((closeSidebar: () => void) => ReactNode);
  activeTag?: string | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  api?: DocumentApi | undefined;
  accountScope?: string | undefined;
  currentDocumentId?: string | undefined;
  onOpenFromPanel?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy: boolean;
  createPageError?: string | null | undefined;
  navigate: (href: string) => Promise<boolean>;
  openSearch: () => void;
  openQuickCapture: () => void;
  openSettings: (href: string) => void;
  openTrash: () => void;
  openShortcuts: () => void;
  dispatch: (action: ShellLayoutAction) => void;
}) {
  return (
    <div data-shell-sidebar className="h-full min-h-0">
      <Sidebar
        active={activeArea}
        homeActive={
          contentLayout === 'home' ||
          (contentLayout === 'pending' && activeArea === 'knowledge' && documentTitle === '首页')
        }
        settingsHref={settingsHref}
        onNavigate={href => {
          void navigate(href);
        }}
        onOpenCommandPalette={openSearch}
        onQuickCapture={openQuickCapture}
        onToggleCollapsed={() => dispatch({ type: 'toggleSidebar' })}
        account={
          <ShellAccountMenu
            onSettings={() => openSettings(settingsHref)}
            onOpenTrash={openTrash}
            onOpenShortcuts={openShortcuts}
          />
        }
        context={
          (contentLayout === 'collection' || contentLayout === 'agent') && sidebarContext != null ? (
            typeof sidebarContext === 'function' ? (
              sidebarContext(() => dispatch({ type: 'setDrawer', open: false }))
            ) : (
              sidebarContext
            )
          ) : activeArea === 'knowledge' && sidebarContext !== null ? (
            <Suspense
              fallback={
                <div aria-hidden="true" className="space-y-2 px-1.5 py-1">
                  <Skeleton className="h-8 w-full rounded-full bg-kb-well" />
                  <Skeleton className="h-5 w-12 rounded-full bg-kb-well" />
                  {[82, 68, 90, 60].map((width, index) => (
                    <div key={index} className={index === 1 ? 'flex h-7 items-center pl-4' : 'flex h-7 items-center'}>
                      <Skeleton className="h-3 rounded-full bg-kb-well" style={{ width: `${width}%` }} />
                    </div>
                  ))}
                </div>
              }
            >
              <KnowledgeSidebar
                isHome={contentLayout === 'home'}
                isAllDocs={contentLayout === 'all-docs'}
                activeTag={activeTag}
                tagsApi={tagsApi}
                onNavigate={href => {
                  void navigate(href);
                }}
                api={api}
                workspaceId={accountScope}
                currentDocumentId={currentDocumentId}
                onOpenDocument={onOpenFromPanel}
                onMoveDocument={onMoveDocument}
                onCreatePage={onCreatePage}
                createPageBusy={createPageBusy}
                createPageError={createPageError}
              />
            </Suspense>
          ) : null
        }
      />
    </div>
  );
}

export function WorkspaceDocumentCanvas({
  focusMode,
  htmlOpenError,
  saveStatus,
  saveStatusDescription,
  onSaveStatusClick,
  rawCanvas,
  contentLayout,
  documentLayout,
  readingWidth,
  readingFont,
  currentDocumentId,
  documentTitle,
  documentLoading,
  documentPreparing,
  documentEditingDisabled,
  documentContent,
  referenceTargets,
  backlinks,
  tagsApi,
  shellRef,
  toolbarBinding,
  rightPanelOpen,
  askAgentContextValue,
  editor,
  onDocumentTitleChange,
  onDocumentTitleCompositionChange,
  onOpenFromPanel,
  onNavigate,
  onSelectContextTab,
  onExpandContext,
  onExitFocusMode,
}: WorkspaceDocumentContent & {
  focusMode: boolean;
  htmlOpenError: string | null;
  saveStatus: SaveStatus;
  saveStatusDescription?: string | undefined;
  onSaveStatusClick?: (() => void) | undefined;
  rawCanvas: boolean;
  contentLayout: string;
  documentLayout: boolean;
  readingWidth: ReadingWidthPreference;
  readingFont: ReadingFontPreference;
  documentTitle: string;
  documentLoading: boolean;
  documentPreparing: boolean;
  documentEditingDisabled: boolean;
  tagsApi?: DocumentTagsApi | undefined;
  shellRef: RefObject<HTMLDivElement | null>;
  toolbarBinding: ToolbarBinding | null;
  rightPanelOpen: boolean;
  askAgentContextValue: AskAgentAction | null;
  editor: ReactNode;
  onDocumentTitleChange?: ((title: string) => void) | undefined;
  onDocumentTitleCompositionChange?: ((composing: boolean) => void) | undefined;
  onOpenFromPanel?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  onNavigate: (href: string) => Promise<boolean>;
  onSelectContextTab: (tab: ContextTab) => void;
  onExpandContext: () => void;
  onExitFocusMode: () => void;
}) {
  return (
    <>
      {focusMode && (
        <div className="fixed top-3.5 right-4 z-30">
          <Button
            variant="glass"
            size="sm"
            type="button"
            aria-label="退出专注模式"
            onClick={onExitFocusMode}
            className="h-9 gap-1.5 rounded-full px-3.5 text-xs text-kb-ink-2 opacity-85 transition-opacity duration-200 hover:text-kb-ink hover:opacity-100 focus-visible:opacity-100"
          >
            <Minimize2 size={13} aria-hidden="true" />
            <span>退出专注</span>
            <Kbd className="ml-0.5 text-[10px]">⌘⇧F</Kbd>
          </Button>
        </div>
      )}
      {htmlOpenError && (
        <p role="alert" className="px-6 text-kb-danger">
          {htmlOpenError}
        </p>
      )}
      {saveStatusDescription && ['offline', 'conflict', 'storage-error'].includes(saveStatus) && (
        <div role="status" className="flex items-center gap-2 px-6 py-2 text-kb-warning">
          <span>{saveStatusDescription}</span>
          {onSaveStatusClick && (
            <Button variant="ghost" size="sm" onClick={onSaveStatusClick}>
              {saveStatus === 'conflict' ? '处理冲突' : '重试保存'}
            </Button>
          )}
        </div>
      )}
      {rawCanvas ? (
        editor
      ) : (
        <article
          className={
            contentLayout === 'home'
              ? 'workspace-home-canvas mx-auto w-full min-w-0 max-w-[1280px]'
              : contentLayout === 'all-docs'
                ? 'workspace-all-docs-canvas mx-auto w-full min-w-0 max-w-[1280px]'
                : contentLayout === 'collection'
                  ? 'collection-canvas mx-auto my-6 w-full min-w-0 max-w-[1440px] px-6 has-[.inbox-workspace]:my-0 has-[.inbox-workspace]:flex has-[.inbox-workspace]:max-w-none has-[.inbox-workspace]:flex-1 has-[.inbox-workspace]:flex-col has-[.inbox-workspace]:px-0 [&>.editor-slot:has(.inbox-workspace)]:flex [&>.editor-slot:has(.inbox-workspace)]:flex-1 [&>.editor-slot:has(.inbox-workspace)]:flex-col'
                  : cn(
                      'writing-canvas kb-reading-sheet box-border mx-auto mt-0.5 sm:mt-1 mb-10 w-[calc(100%-16px)] sm:w-[calc(100%-32px)] min-w-0 rounded-kb-panel sm:rounded-kb-hero-panel px-5 py-6 md:px-12 md:py-10',
                      readingWidth === 'wide' ? 'max-w-[1040px]' : 'max-w-[780px]',
                    )
          }
          data-reading-width={readingWidth}
          data-reading-font={readingFont}
          data-document-id={currentDocumentId}
          tabIndex={-1}
        >
          {contentLayout === 'document' && (
            <DocumentTitleInput
              title={documentTitle}
              documentId={currentDocumentId}
              disabled={documentLoading || documentEditingDisabled || onDocumentTitleChange === undefined}
              onCompositionChange={composing => {
                onDocumentTitleCompositionChange?.(composing);
              }}
              onEnter={() => {
                shellRef.current
                  ?.querySelector<HTMLElement>('.editor-slot [contenteditable="true"][role="textbox"]')
                  ?.focus();
                if (toolbarBinding?.editor.isEditable) toolbarBinding.editor.commands.focus('start');
              }}
              onChange={onDocumentTitleChange}
            />
          )}
          {currentDocumentId &&
            contentLayout === 'document' &&
            (documentLoading ? (
              <div aria-hidden="true" className="mb-[22px] flex min-h-5 items-center gap-3">
                <Skeleton className="h-3.5 w-14 rounded-full bg-kb-subtle" />
              </div>
            ) : (
              <Suspense
                fallback={
                  <div aria-hidden="true" className="mb-[22px] flex min-h-5 items-center gap-3">
                    <Skeleton className="h-3.5 w-14 rounded-full bg-kb-subtle" />
                  </div>
                }
              >
                <WorkspaceReferencesSummary
                  documentId={currentDocumentId}
                  content={documentContent}
                  targets={referenceTargets}
                  backlinks={backlinks}
                  tagsApi={tagsApi}
                  showTags
                  onOpenTag={tag => void onNavigate(`/all-docs?tag=${encodeURIComponent(tag)}`)}
                  onOpen={tab => {
                    onSelectContextTab(tab);
                    onExpandContext();
                  }}
                />
              </Suspense>
            ))}
          <div
            aria-busy={documentLoading || documentPreparing}
            className="editor-slot md:max-[1180px]:has-[.document-editor[data-editable=true]]:pl-9 min-h-64 text-base leading-[1.8] text-kb-fg"
          >
            <AskAgentContext.Provider value={askAgentContextValue}>{editor}</AskAgentContext.Provider>
          </div>
        </article>
      )}
      {documentLayout && !documentLoading && (focusMode || !rightPanelOpen) && (
        <Suspense fallback={null}>
          <FloatingEdgeToc
            documentId={currentDocumentId}
            content={documentContent}
            editorRoot={shellRef}
            onOpen={onOpenFromPanel}
          />
        </Suspense>
      )}
    </>
  );
}
