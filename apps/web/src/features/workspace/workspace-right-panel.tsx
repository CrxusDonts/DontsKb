import { IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { PanelRight } from 'lucide-react';
import { type ComponentProps, lazy, type ReactNode, type RefObject, Suspense } from 'react';
import type { DocumentTagsApi } from '../documents/tags/use-document-tags';
import { ShellAgentPanel } from '../shell/shared-shell';
import type { ContextTab } from './panels/context-panel';
import type { WorkspaceDocumentContent } from './workspace-live-content';

const ContextPanel = lazy(() =>
  import('./workspace-content-regions').then(m => ({ default: m.WorkspaceContextPanel })),
);

export function WorkspaceRightPanel({
  detailsMounted,
  contextOpen,
  agentMounted,
  agentOpen,
  documentLayout,
  documentLoading,
  currentDocumentId,
  documentTitle,
  documentRevision,
  documentContent,
  backlinks,
  referenceTargets,
  tagsApi,
  history,
  selectedContextTab,
  onSelectContextTab,
  shellRef,
  onClosePanel,
  onSwitchToAgent,
  onSwitchToDetails,
  onOpenFromPanel,
  agentSelection,
  onSelectionConsumed,
  onOpenFullPage,
  beforeAgentApply,
  canInsertIntoDocument,
  onInsertToDocument,
  onCreatePageFromAnswer,
  hasActiveSelection,
}: WorkspaceDocumentContent & {
  detailsMounted: boolean;
  contextOpen: boolean;
  agentMounted: boolean;
  agentOpen: boolean;
  documentLayout: boolean;
  documentLoading: boolean;
  documentTitle: string;
  documentRevision?: number | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  history?: ReactNode | undefined;
  selectedContextTab: ContextTab;
  onSelectContextTab: (tab: ContextTab) => void;
  shellRef: RefObject<HTMLDivElement | null>;
  onClosePanel: () => void;
  onSwitchToAgent: () => void;
  onSwitchToDetails: () => void;
  onOpenFromPanel?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  agentSelection: ComponentProps<typeof ShellAgentPanel>['selection'];
  onSelectionConsumed: () => void;
  onOpenFullPage: (href: string) => void;
  beforeAgentApply?: ComponentProps<typeof ShellAgentPanel>['beforeConfirm'];
  canInsertIntoDocument: boolean;
  onInsertToDocument?: ComponentProps<typeof ShellAgentPanel>['onInsertToDocument'];
  onCreatePageFromAnswer?: ComponentProps<typeof ShellAgentPanel>['onCreatePageFromAnswer'];
  hasActiveSelection: boolean;
}) {
  // Retain the outgoing view only while its inert rail slides away. Switching
  // between Details and Agent within an open rail remains immediate.
  const hiddenClass =
    contextOpen || agentOpen
      ? 'hidden'
      : 'hidden motion-safe:transition-[display] motion-safe:transition-discrete motion-safe:duration-(--kb-dur-panel)';
  return (
    <>
      {detailsMounted && (
        <div
          hidden={!contextOpen}
          aria-hidden={!contextOpen || undefined}
          inert={!contextOpen}
          className={cn('h-full min-h-0 flex-1 flex-col', contextOpen ? 'flex' : hiddenClass)}
        >
          <Suspense
            fallback={
              <div
                role="status"
                aria-label="正在载入页面详情"
                aria-busy="true"
                className="context-panel flex h-full min-h-0 flex-col bg-transparent"
              >
                <span className="sr-only">正在载入页面详情</span>
                <div className="flex h-[50px] shrink-0 items-center justify-between border-b-[0.5px] border-kb-hairline px-4">
                  <Skeleton className="h-4 w-28 rounded-full" />
                  <Skeleton className="size-7 rounded-full bg-kb-well" />
                </div>
                <div className="flex gap-2 border-b-[0.5px] border-kb-hairline px-4 py-2.5">
                  {[36, 36, 52, 36, 36].map((width, index) => (
                    <Skeleton key={index} className="h-6 rounded-full bg-kb-well" style={{ width }} />
                  ))}
                </div>
                <div className="space-y-3 p-4">
                  <Skeleton className="h-3.5 w-4/5 rounded-full" />
                  <Skeleton className="h-3.5 w-3/5 rounded-full bg-kb-well" />
                  <Skeleton className="h-3.5 w-11/12 rounded-full" />
                  <Skeleton className="h-3.5 w-2/3 rounded-full bg-kb-well" />
                </div>
              </div>
            }
          >
            <ContextPanel
              embedded
              onCollapse={onClosePanel}
              onSwitchToAgent={onSwitchToAgent}
              editorRoot={shellRef}
              documentLoading={documentLoading}
              documentId={documentLoading ? undefined : currentDocumentId}
              documentRevision={documentLoading ? undefined : documentRevision}
              backlinks={backlinks}
              referenceTargets={referenceTargets}
              tagsApi={tagsApi}
              onOpenDocument={onOpenFromPanel}
              content={documentContent}
              history={history}
              activeTab={selectedContextTab}
              onActiveTabChange={onSelectContextTab}
            />
          </Suspense>
        </div>
      )}
      {agentMounted && (
        <div
          hidden={!agentOpen}
          aria-hidden={!agentOpen || undefined}
          inert={!agentOpen}
          className={cn('h-full min-h-0 flex-1 flex-col', agentOpen ? 'flex' : hiddenClass)}
        >
          <ShellAgentPanel
            visible
            selection={agentSelection}
            onSelectionConsumed={onSelectionConsumed}
            headerAccessory={
              documentLayout ? (
                <Tooltip content="切换到页面详情" shortcut="⌘⇧I">
                  <IconButton label="切换到页面详情" icon={<PanelRight aria-hidden />} onClick={onSwitchToDetails} />
                </Tooltip>
              ) : undefined
            }
            onOpenFullPage={onOpenFullPage}
            currentDocument={
              currentDocumentId && documentRevision
                ? { id: currentDocumentId, title: documentTitle, revision: documentRevision }
                : undefined
            }
            beforeConfirm={beforeAgentApply}
            onInsertToDocument={canInsertIntoDocument ? onInsertToDocument : undefined}
            onCreatePageFromAnswer={onCreatePageFromAnswer}
            hasActiveSelection={hasActiveSelection}
            onClose={onClosePanel}
          />
        </div>
      )}
    </>
  );
}
