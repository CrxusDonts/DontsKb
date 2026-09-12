import type { EditorDocument } from '@dontskb/editor';
import {
  CaretRightIcon,
  ClockCounterClockwiseIcon,
  LinkSimpleIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react';
import { type ReactNode, type RefObject, useId, useRef, useState } from 'react';

import { BacklinksPanel } from '../documents/backlinks-panel';
import { TagEditor } from '../documents/tag-editor';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentTagsApi } from '../documents/use-document-tags';

export type ContextTab = 'Backlinks' | 'Properties' | 'History';

interface ContextPanelProps {
  onCollapse: () => void;
  editorRoot?: RefObject<HTMLElement | null> | undefined;
  activeBlockId?: string | undefined;
  documentId?: string | undefined;
  backlinks?: BacklinksState | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  content?: EditorDocument | undefined;
  history?: ReactNode | undefined;
  activeTab?: ContextTab | undefined;
  onActiveTabChange?: ((tab: ContextTab) => void) | undefined;
}

const tabIcons = {
  Backlinks: LinkSimpleIcon,
  Properties: SlidersHorizontalIcon,
  History: ClockCounterClockwiseIcon,
} as const;
const tabLabels: Record<ContextTab, string> = { Backlinks: '反向链接', Properties: '属性', History: '历史' };
const contextTabs = Object.keys(tabIcons) as ContextTab[];

const emptyBacklinks: BacklinksState = {
  items: [],
  isPending: false,
  error: null,
  retry: () => undefined,
};

export function ContextPanel({
  onCollapse,
  documentId,
  backlinks = emptyBacklinks,
  tagsApi,
  onOpenDocument,
  history,
  activeTab: controlledActiveTab,
  onActiveTabChange,
}: ContextPanelProps) {
  const [localActiveTab, setLocalActiveTab] = useState<ContextTab>('Backlinks');
  const activeTab = controlledActiveTab ?? localActiveTab;
  const tabsId = useId();
  const tabRefs = useRef<Partial<Record<ContextTab, HTMLButtonElement | null>>>({});
  const selectTab = (tab: ContextTab) => {
    setLocalActiveTab(tab);
    onActiveTabChange?.(tab);
  };

  return (
    <aside
      aria-label="页面详情"
      className="context-panel workspace-panel sticky top-0 flex h-dvh min-w-0 flex-col self-start overflow-hidden border-0 border-l border-solid border-subtle bg-surface px-3 py-4 max-[1439px]:fixed max-[1439px]:inset-y-0 max-[1439px]:right-0 max-[1439px]:z-3 max-[1439px]:w-[min(288px,calc(100vw-1rem))] max-[1439px]:shadow-xl"
    >
      <div className="panel-heading flex shrink-0 items-center justify-between gap-2 min-h-9 px-2">
        <span className="panel-title text-sm font-semibold tracking-tight">页面详情</span>
        <button className="icon-button" type="button" aria-label="关闭页面详情面板" onClick={onCollapse}>
          <CaretRightIcon aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div
        className="context-tabs state-switch my-4 grid shrink-0 grid-cols-3 gap-1 border-0 border-b border-solid border-subtle pb-2"
        role="tablist"
        aria-label="页面详情分类"
      >
        {contextTabs.map((tab, index) => {
          const Icon = tabIcons[tab];
          const isActive = activeTab === tab;

          return (
            <button
              key={tab}
              className="context-tab state-switch-option flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-md border-0 bg-transparent px-1 text-xs whitespace-nowrap text-muted cursor-pointer hover:bg-hover hover:text-foreground aria-selected:bg-selected aria-selected:text-foreground aria-selected:font-semibold"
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
              <Icon aria-hidden="true" size={16} />
              <span>{tabLabels[tab]}</span>
            </button>
          );
        })}
      </div>

      <div
        className="context-content state-switch-panel min-h-0 flex-1 overflow-auto overscroll-contain text-[13px] leading-relaxed text-muted [&_p]:m-0"
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === 'Backlinks' && (
          <BacklinksPanel key={documentId ?? 'no-document'} backlinks={backlinks} onOpenDocument={onOpenDocument} />
        )}
        {activeTab === 'Properties' &&
          (documentId === undefined ? (
            <p>选择页面后可编辑属性。</p>
          ) : (
            <TagEditor key={documentId} documentId={documentId} api={tagsApi} />
          ))}
        {activeTab === 'History' && (history ?? <p className="context-empty">选择页面后可查看版本历史。</p>)}
      </div>
    </aside>
  );
}
