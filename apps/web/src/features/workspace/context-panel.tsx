import type { EditorDocument } from '@dontskb/editor';
import { CaretRight, ClockCounterClockwise, LinkSimple, ListBullets, SlidersHorizontal } from '@phosphor-icons/react';
import { type ReactNode, useMemo, useState } from 'react';

import { BacklinksPanel } from '../documents/backlinks-panel';
import { TagEditor } from '../documents/tag-editor';
import { deriveDocumentOutline } from '../documents/document-outline';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentTagsApi } from '../documents/use-document-tags';

export type ContextTab = 'Outline' | 'Backlinks' | 'Properties' | 'History';

interface ContextPanelProps {
  onCollapse: () => void;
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
  content,
  history,
  activeTab: controlledActiveTab,
  onActiveTabChange,
}: ContextPanelProps) {
  const [localActiveTab, setLocalActiveTab] = useState<ContextTab>('Outline');
  const activeTab = controlledActiveTab ?? localActiveTab;
  const outline = useMemo(() => content === undefined ? [] : deriveDocumentOutline(content), [content]);

  return (
    <aside aria-label="Page context" className="context-panel workspace-panel">
      <div className="panel-heading">
        <span className="panel-title">Page context</span>
        <button className="icon-button" type="button" aria-label="Collapse page context" onClick={onCollapse}>
          <CaretRight aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="context-tabs" role="tablist" aria-label="Page context sections">
        {(Object.keys(tabIcons) as ContextTab[]).map((tab) => {
          const Icon = tabIcons[tab];
          const isActive = activeTab === tab;

          return (
            <button
              key={tab}
              className="context-tab"
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`Show ${tab.toLowerCase()}`}
              onClick={() => {
                setLocalActiveTab(tab);
                onActiveTabChange?.(tab);
              }}
            >
              <Icon aria-hidden="true" size={16} />
              <span>{tab}</span>
            </button>
          );
        })}
      </div>

      <div className="context-content" role="tabpanel" aria-label={`${activeTab} panel`}>
        {activeTab === 'Outline' && (
          outline.length === 0
            ? <p className="context-empty">此页面还没有标题。</p>
            : (
              <ol className="outline-list">
                {outline.map((entry) => (
                  <li key={entry.blockId} data-level={entry.level}>
                    <button
                      type="button"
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
