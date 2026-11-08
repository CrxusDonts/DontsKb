import { IconButton } from '@dontskb/ui/kit/button';
import { X } from 'lucide-react';
import type { EditorDocument } from '@dontskb/editor';
import { ClockCounterClockwiseIcon, InfoIcon, SidebarSimpleIcon } from '@phosphor-icons/react';
import { type ReactNode, type RefObject, useId, useLayoutEffect, useRef, useState } from 'react';
import { EmptyState } from '../../ui/empty-state';
import { Tabs } from '../../ui/tabs';
import { BacklinksPanel } from '../documents/backlinks-panel';
import type { ReferenceTargets } from '../documents/document-references';
import { ReferencesPanel } from '../documents/references-panel';
import { TagEditor } from '../documents/tag-editor';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentTagsApi } from '../documents/use-document-tags';
import { DocumentOutlinePanel } from './document-outline-panel';
import { useContextPanelMotion } from './use-context-panel-motion';
import './navigation-fidelity.css';

export type ContextTab = 'Outline' | 'References' | 'Backlinks' | 'Properties' | 'History';

interface ContextPanelProps {
  embedded?: boolean;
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
const tabDescriptions: Record<ContextTab, string> = {
  Outline: '沿着文章结构，定位到想读的段落。',
  References: '这篇文章连接到的页面与引用位置。',
  Backlinks: '从其他文章回到这里的引用。',
  Properties: '用标签整理这篇文章。',
  History: '查看内容变化，比较或恢复历史版本。',
};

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
  const [localActiveTab, setLocalActiveTab] = useState<ContextTab>('Outline');
  const activeTab = controlledActiveTab ?? localActiveTab;
  const tabsId = useId();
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
      className="context-panel flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-kb-surface text-kb-fg"
    >
      <div className="flex h-[46px] shrink-0 items-center justify-between gap-2 border-b border-kb-line px-4">
        <span className="panel-title context-panel-title text-sm font-medium tracking-tight">
          <SidebarSimpleIcon size={19} aria-hidden="true" /> 页面详情与关系
        </span>
        <IconButton label="关闭页面详情面板" icon={<X aria-hidden="true" />} onClick={onCollapse} />
      </div>

      <Tabs
        id={tabsId}
        label="页面详情分类"
        value={activeTab}
        onValueChange={selectTab}
        items={contextTabs.map(tab => ({ value: tab, label: tabLabels[tab] }))}
        className="context-tabs state-switch mx-3 mt-3 mb-2 min-w-0 shrink-0 flex-nowrap overflow-x-auto [scrollbar-width:thin] [&>[role=tab]]:min-w-11 [&>[role=tab]]:flex-none [&>[role=tab]]:px-2"
      />

      <div
        className={`context-content state-switch-panel min-h-0 flex-1 overflow-auto overscroll-contain text-sm leading-7 text-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${activeTab === 'Outline' ? 'flex flex-col px-2 pb-3' : 'px-4 pb-6'}`}
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${activeTab}`}
        tabIndex={0}
      >
        {activeTab !== 'Outline' ? (
          <div className="context-section-intro">
            <h2>{tabLabels[activeTab]}</h2>
            <p>{tabDescriptions[activeTab]}</p>
          </div>
        ) : null}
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
    </Container>
  );
}
