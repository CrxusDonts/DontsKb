import type { VirtualElement } from '@floating-ui/dom';
import { FileTextIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';

import type { InternalLinkItem } from './internal-link-items';
import './structure-fidelity.css';
import { useCommandMenuPosition } from './use-command-menu-position';

interface InternalLinkMenuProps {
  items: readonly InternalLinkItem[];
  selectedIndex: number;
  anchor: VirtualElement;
  onSelect: (item: InternalLinkItem) => void;
  query?: string;
}

export function InternalLinkMenu({ items, selectedIndex, anchor, onSelect, query = '' }: InternalLinkMenuProps) {
  const ref = useCommandMenuPosition(anchor, selectedIndex);
  return (
    <div
      id="internal-link-menu"
      ref={ref}
      className="internal-link-menu"
      role="listbox"
      aria-label="链接到页面"
      aria-activedescendant={
        items[selectedIndex] === undefined ? undefined : `internal-link-item-${items[selectedIndex].documentId}`
      }
      style={{ visibility: 'hidden' }}
    >
      <div className="editor-command-query" aria-hidden="true">
        <MagnifyingGlassIcon size={16} />
        <span>{query || '搜索知识节点…'}</span>
        <kbd>Esc</kbd>
      </div>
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
      <div className="editor-command-hints" aria-hidden="true">
        <span>↑ ↓ 选择</span>
        <span>↵ 引用</span>
      </div>
    </div>
  );
}
