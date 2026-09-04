import { CaretRight, LinkSimple, ListBullets, SlidersHorizontal } from '@phosphor-icons/react';
import { useState } from 'react';

interface ContextPanelProps {
  onCollapse: () => void;
}

type ContextTab = 'Outline' | 'Backlinks' | 'Properties';

const tabIcons = {
  Outline: ListBullets,
  Backlinks: LinkSimple,
  Properties: SlidersHorizontal,
} as const;

export function ContextPanel({ onCollapse }: ContextPanelProps) {
  const [activeTab, setActiveTab] = useState<ContextTab>('Outline');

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
              onClick={() => setActiveTab(tab)}
            >
              <Icon aria-hidden="true" size={16} />
              <span>{tab}</span>
            </button>
          );
        })}
      </div>

      <div className="context-content" role="tabpanel" aria-label={`${activeTab} panel`}>
        {activeTab === 'Outline' && (
          <ol className="outline-list">
            <li>Notes</li>
            <li>Next steps</li>
          </ol>
        )}
        {activeTab === 'Backlinks' && <p>No linked pages yet.</p>}
        {activeTab === 'Properties' && <p>Add properties when this page needs structure.</p>}
      </div>
    </aside>
  );
}
