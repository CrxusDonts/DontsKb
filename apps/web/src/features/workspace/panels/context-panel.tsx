import type { EditorDocument } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { IconButton } from '@dontskb/ui/kit/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { History, Info, PanelRight, Sparkles, X } from 'lucide-react';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EmptyState } from '../../../ui/empty-state';
import { LoadingPlaceholder } from '../../../ui/loading-placeholder';
import { BacklinksPanel } from '../../documents/references/backlinks-panel';
import type { ReferenceTargets } from '../../documents/references/document-references';
import { ReferencesPanel } from '../../documents/references/references-panel';
import type { BacklinksState } from '../../documents/references/use-backlinks';
import { TagEditor } from '../../documents/tags/tag-editor';
import type { DocumentTagsApi } from '../../documents/tags/use-document-tags';
import { DocumentOutlinePanel } from './document-outline-panel';
import { useContextPanelMotion } from './use-context-panel-motion';

export type ContextTab = 'Outline' | 'References' | 'Backlinks' | 'Properties' | 'History';

interface ContextPanelProps {
  embedded?: boolean;
  open?: boolean | undefined;
  onCollapse: () => void;
  editorRoot?: RefObject<HTMLElement | null> | undefined;
  activeBlockId?: string | undefined;
  documentId?: string | undefined;
  documentLoading?: boolean | undefined;
  documentRevision?: number | undefined;
  backlinks?: BacklinksState | undefined;
  referenceTargets?: ReferenceTargets | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  content?: EditorDocument | undefined;
  history?: ReactNode | undefined;
  activeTab?: ContextTab | undefined;
  onActiveTabChange?: ((tab: ContextTab) => void) | undefined;
  onSwitchToAgent?: (() => void) | undefined;
}

const tabLabels: Record<ContextTab, string> = {
  Outline: '目录',
  References: '引用',
  Backlinks: '反向链接',
  Properties: '属性',
  History: '历史',
};
const contextTabs = Object.keys(tabLabels) as ContextTab[];

const emptyBacklinks: BacklinksState = {
  items: [],
  isPending: false,
  error: null,
  retry: () => undefined,
};

export function ContextPanel({
  embedded = false,
  open = true,
  onCollapse,
  editorRoot,
  documentLoading,
  documentId,
  documentRevision,
  content,
  referenceTargets,
  backlinks = emptyBacklinks,
  tagsApi,
  onOpenDocument,
  history,
  activeTab: controlledActiveTab,
  onActiveTabChange,
  onSwitchToAgent,
}: ContextPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const present = useContextPanelMotion(open, panelRef);
  const [localActiveTab, setLocalActiveTab] = useState<ContextTab>('Outline');
  const activeTab = controlledActiveTab ?? localActiveTab;
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<ContextTab>>(() => new Set([activeTab]));
  useEffect(() => {
    setVisitedTabs(prev => (prev.has(activeTab) ? prev : new Set([...prev, activeTab])));
  }, [activeTab]);
  const hasVisited = (tab: ContextTab) => tab === activeTab || visitedTabs.has(tab);
  const selectTab = (tab: ContextTab) => {
    setLocalActiveTab(tab);
    onActiveTabChange?.(tab);
  };
  useLayoutEffect(() => {
    if (!open) return;
    panelRef.current
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView?.({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
  }, [activeTab, open]);
  useEffect(() => {
    if (!open) return;
    const dialog = panelRef.current?.closest('[role="dialog"]');
    if (dialog && (document.activeElement === dialog || document.activeElement === document.body)) {
      panelRef.current
        ?.querySelector<HTMLElement>('button[aria-label="关闭页面详情面板"]')
        ?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!present) return null;
  const Container = embedded ? 'section' : 'aside';
  return (
    <Container
      ref={panelRef}
      data-open={open}
      data-tab={activeTab}
      inert={!open}
      aria-hidden={!open || undefined}
      aria-label={embedded ? undefined : '页面详情'}
      className="context-panel flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-transparent text-kb-ink"
    >
      <div className="flex h-[50px] shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline px-4">
        <span className="flex items-center gap-2 text-[14px] font-semibold text-kb-ink">
          <PanelRight size={15} className="text-kb-ink-2" aria-hidden="true" /> 页面详情与关系
        </span>
        <div className="flex items-center gap-0.5">
          {onSwitchToAgent && (
            <IconButton
              label="切换到 Agent 面板"
              title="切换到 Agent (⌘J)"
              icon={<Sparkles aria-hidden="true" />}
              onClick={onSwitchToAgent}
            />
          )}
          <IconButton label="关闭页面详情面板" icon={<X aria-hidden="true" />} onClick={onCollapse} />
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={value => selectTab(value as ContextTab)} className="min-h-0 flex-1 gap-2">
        <TabsList
          onKeyDownCapture={event => {
            if (isImeComposing(event)) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          aria-label="页面详情分类"
          variant="underline"
          className="mx-3 mt-1 max-w-[calc(100%-1.5rem)] shrink-0 overflow-x-auto [scrollbar-width:thin]"
        >
          {contextTabs.map(tab => (
            <TabsTrigger key={tab} value={tab} className="px-[7px] text-xs">
              {tabLabels[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
        {documentLoading ? (
          <TabsContent value={activeTab} className="px-4 pb-6">
            <LoadingPlaceholder compact label={`正在加载${tabLabels[activeTab]}…`} />
          </TabsContent>
        ) : (
          contextTabs.map(tab => {
            const mounted = hasVisited(tab);
            return (
              <TabsContent
                key={tab}
                value={tab}
                forceMount={mounted ? true : undefined}
                className={`min-h-0 overflow-y-auto overscroll-contain text-[13px] leading-6 text-kb-fg-muted data-[state=inactive]:hidden ${tab === 'Outline' ? 'flex flex-col px-3 pb-3' : 'px-4 pb-6'}`}
              >
                {mounted && (
                  <>
                    {tab === 'Outline' && editorRoot && (
                      <DocumentOutlinePanel
                        documentId={documentId}
                        content={content}
                        editorRoot={editorRoot}
                        onOpen={onOpenDocument}
                      />
                    )}
                    {tab === 'References' && (
                      <ReferencesPanel
                        key={documentId ?? 'no-document'}
                        documentId={documentId}
                        content={content}
                        targets={referenceTargets}
                        onOpenDocument={onOpenDocument}
                      />
                    )}
                    {tab === 'Backlinks' && (
                      <BacklinksPanel
                        key={documentId ?? 'no-document'}
                        backlinks={backlinks}
                        onOpenDocument={onOpenDocument}
                      />
                    )}
                    {tab === 'Properties' &&
                      (documentId === undefined ? (
                        <EmptyState icon={<Info size={24} />}>选择页面后查看属性与整理信息。</EmptyState>
                      ) : (
                        <>
                          {documentRevision !== undefined && (
                            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 text-xs">
                              <dt className="text-kb-ink-2">当前版本</dt>
                              <dd className="kb-tabular m-0 text-kb-ink">第 {documentRevision} 版</dd>
                            </dl>
                          )}
                          <TagEditor key={documentId} documentId={documentId} api={tagsApi} />
                        </>
                      ))}
                    {tab === 'History' &&
                      (history ?? <EmptyState icon={<History size={24} />}>选择页面后查看并恢复历史版本。</EmptyState>)}
                  </>
                )}
              </TabsContent>
            );
          })
        )}
      </Tabs>
    </Container>
  );
}
