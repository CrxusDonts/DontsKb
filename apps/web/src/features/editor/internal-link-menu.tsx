import { FileTextIcon } from '@phosphor-icons/react';

import type { InternalLinkItem } from './internal-link-items';

interface InternalLinkMenuProps {
  items: readonly InternalLinkItem[];
  selectedIndex: number;
  position: { left: number; top: number };
  onSelect: (item: InternalLinkItem) => void;
}

export function InternalLinkMenu({ items, selectedIndex, position, onSelect }: InternalLinkMenuProps) {
  return (
    <div
      id="internal-link-menu"
      className="internal-link-menu"
      role="listbox"
      aria-label="链接到页面"
      aria-activedescendant={
        items[selectedIndex] === undefined ? undefined : `internal-link-item-${items[selectedIndex].documentId}`
      }
      style={{ left: position.left, top: position.top }}
    >
      <div className="internal-link-menu-label">链接到页面</div>
      {items.length === 0 ? (
        <div className="internal-link-menu-empty" role="status">
          没有找到匹配的页面
        </div>
      ) : (
        items.map((item, index) => (
          <button
            className="internal-link-menu-item"
            id={`internal-link-item-${item.documentId}`}
            key={item.documentId}
            type="button"
            role="option"
            aria-selected={index === selectedIndex}
            onPointerDown={event => event.preventDefault()}
            onClick={() => onSelect(item)}
          >
            <span className="internal-link-menu-icon">
              <FileTextIcon aria-hidden="true" size={18} />
            </span>
            <span className="internal-link-menu-item-label">{item.label}</span>
          </button>
        ))
      )}
    </div>
  );
}
