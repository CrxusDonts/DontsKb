import type { EditorDocument } from '@dontskb/editor';
import { CaretRightIcon, ClockCounterClockwiseIcon, InfoIcon } from '@phosphor-icons/react';
import { type ReactNode, type RefObject, useId, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { EmptyState } from '../../ui/empty-state';
import { BacklinksPanel } from '../documents/backlinks-panel';
import type { ReferenceTargets } from '../documents/document-references';
import { ReferencesPanel } from '../documents/references-panel';
import { TagEditor } from '../documents/tag-editor';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentTagsApi } from '../documents/use-document-tags';
import { DocumentOutlinePanel } from './document-outline-panel';
import { useContextPanelMotion } from './use-context-panel-motion';

export type ContextTab = 'Outline' | 'References' | 'Backlinks' | 'Properties' | 'History';

interface ContextPanelProps {
  open?: boolean | undefined;
  onCollapse: () => void;
  editorRoot?: RefObject<HTMLElement | null> | undefined;
  activeBlockId?: string | undefined;
  documentId?: string | undefined;
  backlinks?: BacklinksState | undefined;
  referenceTargets?: ReferenceTargets | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  content?: EditorDocument | undefined;
  history?: ReactNode | undefined;
  activeTab?: ContextTab | undefined;
  onActiveTabChange?: ((tab: ContextTab) => void) | undefined;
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
  open = true,
  onCollapse,
  editorRoot,
  documentId,
  content,
  referenceTargets,
  backlinks = emptyBacklinks,
  tagsApi,
  onOpenDocument,
  history,
  activeTab: controlledActiveTab,
  onActiveTabChange,
}: ContextPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const present = useContextPanelMotion(open, panelRef);
  const [localActiveTab, setLocalActiveTab] = useState<ContextTab>('References');
  const activeTab = controlledActiveTab ?? localActiveTab;
  const tabsId = useId();
  const tabRefs = useRef<Partial<Record<ContextTab, HTMLButtonElement | null>>>({});
  const selectTab = (tab: ContextTab) => {
    setLocalActiveTab(tab);
    onActiveTabChange?.(tab);
  };

  if (!present) return null;
  return (
    <aside
      ref={panelRef}
      data-open={open}
      inert={!open}
      aria-hidden={!open || undefined}
      aria-label="页面详情"
      className="context-panel workspace-panel sticky top-0 flex h-dvh min-w-0 flex-col self-start overflow-hidden border-0 border-l border-solid border-subtle bg-panel text-foreground max-[1439px]:fixed max-[1439px]:inset-y-0 max-[1439px]:right-0 max-[1439px]:z-30 max-[1439px]:w-[min(320px,calc(100vw-1rem))] max-[1439px]:shadow-[var(--shadow-overlay)]"
    >
      <div className="panel-heading flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-subtle px-4">
        <span className="panel-title text-sm font-medium tracking-tight">页面详情</span>
        <Button
          variant="ghost"
          size="icon"
          className="icon-button size-8"
          type="button"
          aria-label="关闭页面详情面板"
          onClick={onCollapse}
        >
          <CaretRightIcon aria-hidden="true" size={18} weight="bold" />
        </Button>
      </div>

      <div
        className="context-tabs state-switch mx-3 mt-4 mb-3 grid shrink-0 grid-cols-[1fr_1fr_1.6fr_1fr_1fr] gap-1 rounded-lg border border-solid border-subtle bg-surface p-1"
        role="tablist"
        aria-label="页面详情分类"
      >
        {contextTabs.map((tab, index) => {
          const isActive = activeTab === tab;

          return (
            <Button
              variant="ghost"
              key={tab}
              className="context-tab state-switch-option min-h-11 w-full gap-1 rounded-md border-0 px-1 text-[13px] whitespace-nowrap text-muted hover:bg-hover hover:text-foreground aria-selected:bg-selected aria-selected:text-accent aria-selected:font-medium"
              type="button"
              role="tab"
              id={`${tabsId}-${tab}`}
              ref={element => {
                tabRefs.current[tab] = element;
              }}
              aria-selected={isActive}
              aria-controls={isActive ? `${tabsId}-panel` : undefined}
              tabIndex={isActive ? 0 : -1}
              onClick={() => selectTab(tab)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
                const next =
                  event.key === 'ArrowRight'
                    ? (index + 1) % contextTabs.length
                    : event.key === 'ArrowLeft'
                      ? (index - 1 + contextTabs.length) % contextTabs.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? contextTabs.length - 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                const target = contextTabs[next]!;
                selectTab(target);
                tabRefs.current[target]?.focus();
              }}
            >
              <span>{tabLabels[tab]}</span>
            </Button>
          );
        })}
      </div>

      <div
        className={`context-content state-switch-panel min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-6 text-sm leading-7 text-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${activeTab === 'Outline' ? 'flex flex-col' : ''}`}
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === 'Outline' && editorRoot && (
          <DocumentOutlinePanel
            documentId={documentId}
            content={content}
            editorRoot={editorRoot}
            onOpen={onOpenDocument}
          />
        )}
        {activeTab === 'References' && (
          <ReferencesPanel
            key={documentId ?? 'no-document'}
            documentId={documentId}
            content={content}
            targets={referenceTargets}
            onOpenDocument={onOpenDocument}
          />
        )}
        {activeTab === 'Backlinks' && (
          <BacklinksPanel key={documentId ?? 'no-document'} backlinks={backlinks} onOpenDocument={onOpenDocument} />
        )}
        {activeTab === 'Properties' &&
          (documentId === undefined ? (
            <EmptyState icon={<InfoIcon size={24} />}>选择页面后查看属性与整理信息。</EmptyState>
          ) : (
            <TagEditor key={documentId} documentId={documentId} api={tagsApi} />
          ))}
        {activeTab === 'History' &&
          (history ?? (
            <EmptyState icon={<ClockCounterClockwiseIcon size={24} />}>选择页面后查看并恢复历史版本。</EmptyState>
          ))}
      </div>
    </aside>
  );
}
