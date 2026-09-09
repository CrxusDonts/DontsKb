import type { EditorDocument } from '@dontskb/editor';
import { CaretRight, ClockCounterClockwise, LinkSimple, ListBullets, SlidersHorizontal } from '@phosphor-icons/react';
import { type ReactNode, type RefObject, useId, useMemo, useRef, useState } from 'react';

import { useActiveHeading } from './use-active-heading';
import { BacklinksPanel } from '../documents/backlinks-panel';
import { TagEditor } from '../documents/tag-editor';
import { deriveDocumentOutline } from '../documents/document-outline';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentTagsApi } from '../documents/use-document-tags';

export type ContextTab = 'Outline' | 'Backlinks' | 'Properties' | 'History';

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
  Outline: ListBullets,
  Backlinks: LinkSimple,
  Properties: SlidersHorizontal,
  History: ClockCounterClockwise,
} as const;
const tabLabels: Record<ContextTab, string> = { Outline: '大纲', Backlinks: '反向链接', Properties: '属性', History: '历史' };
const contextTabs = Object.keys(tabIcons) as ContextTab[];

const emptyBacklinks: BacklinksState = {
  items: [],
  isPending: false,
  error: null,
  retry: () => undefined,
};

export function ContextPanel({
  onCollapse,
  editorRoot,
  activeBlockId: suppliedActiveBlockId,
  documentId,
  backlinks = emptyBacklinks,
  tagsApi,
  onOpenDocument,
  content,
  history,
  activeTab: controlledActiveTab,
  onActiveTabChange,
}: ContextPanelProps) {
  const [localActiveTab, setLocalActiveTab] = useState<ContextTab>('Outline');
  const activeTab = controlledActiveTab ?? localActiveTab;
  const fallbackRoot = useRef<HTMLElement | null>(null);
  const observedActiveBlockId = useActiveHeading(editorRoot ?? fallbackRoot, documentId, activeTab === 'Outline');
  const activeBlockId = suppliedActiveBlockId ?? observedActiveBlockId;
  const outline = useMemo(() => activeTab !== 'Outline' || content === undefined ? [] : deriveDocumentOutline(content), [content, activeTab]);
  const tabsId = useId();
  const tabRefs = useRef<Partial<Record<ContextTab, HTMLButtonElement | null>>>({});
  const selectTab = (tab: ContextTab) => {
    setLocalActiveTab(tab);
    onActiveTabChange?.(tab);
  };

  return (
    <aside aria-label="页面详情" className="context-panel workspace-panel">
      <div className="panel-heading">
        <span className="panel-title">页面详情</span>
        <button className="icon-button" type="button" aria-label="关闭页面详情面板" onClick={onCollapse}>
          <CaretRight aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="context-tabs" role="tablist" aria-label="页面详情分类">
        {contextTabs.map((tab, index) => {
          const Icon = tabIcons[tab];
          const isActive = activeTab === tab;

          return (
            <button
              key={tab}
              className="context-tab"
              type="button"
              role="tab"
              id={`${tabsId}-${tab}`}
              ref={element => { tabRefs.current[tab] = element; }}
              aria-selected={isActive}
              aria-controls={isActive ? `${tabsId}-panel` : undefined}
              tabIndex={isActive ? 0 : -1}
              onClick={() => selectTab(tab)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
                const next = event.key === 'ArrowRight' ? (index + 1) % contextTabs.length
                  : event.key === 'ArrowLeft' ? (index - 1 + contextTabs.length) % contextTabs.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? contextTabs.length - 1 : null;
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

      <div className="context-content" role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${activeTab}`} tabIndex={0}>
        {activeTab === 'Outline' && (
          outline.length === 0
            ? <p className="context-empty">正文中还没有标题块。</p>
            : (
              <ol className="outline-list">
                {outline.map((entry) => (
                  <li key={entry.blockId} data-level={entry.level}>
                    <button
                      type="button"
                      title={entry.title}
                      aria-current={activeBlockId === entry.blockId ? 'location' : undefined}
                      onClick={() => documentId === undefined ? undefined : onOpenDocument?.(documentId, entry.blockId)}
                    >
                      {entry.title}
                    </button>
                  </li>
                ))}
              </ol>
            )
        )}
        {activeTab === 'Backlinks' && (
          <BacklinksPanel
            key={documentId ?? 'no-document'}
            backlinks={backlinks}
            onOpenDocument={onOpenDocument}
          />
        )}
        {activeTab === 'Properties' && (
          documentId === undefined
            ? <p>选择页面后可编辑属性。</p>
            : <TagEditor key={documentId} documentId={documentId} api={tagsApi} />
        )}
        {activeTab === 'History' && (history ?? <p className="context-empty">选择页面后可查看版本历史。</p>)}
      </div>
    </aside>
  );
}
