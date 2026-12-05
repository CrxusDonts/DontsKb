import type { VirtualElement } from '@floating-ui/dom';
import { FileText, Search } from 'lucide-react';
import type { InternalLinkItem } from './internal-link-items';
import { commandHintsClass, commandItemClass, commandMenuClass, commandQueryClass } from './slash-menu';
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
      className={commandMenuClass}
      role="listbox"
      aria-label="链接到页面"
      aria-activedescendant={
        items[selectedIndex] === undefined ? undefined : `internal-link-item-${items[selectedIndex].documentId}`
      }
      style={{ visibility: 'hidden' }}
    >
      <div className={commandQueryClass} aria-hidden="true">
        <Search size={16} />
        <span>{query || '搜索知识节点…'}</span>
        <kbd>Esc</kbd>
      </div>
      <div className="px-2 py-1.5 text-xs font-medium text-kb-fg-muted">链接到页面</div>
      {items.length === 0 ? (
        <div className="p-4 text-center text-[13px] text-kb-fg-muted" role="status">
          没有找到匹配的页面
        </div>
      ) : (
        items.map((item, index) => (
          <button
            className={commandItemClass}
            id={`internal-link-item-${item.documentId}`}
            key={item.documentId}
            type="button"
            role="option"
            aria-selected={index === selectedIndex}
            onPointerDown={event => event.preventDefault()}
            onClick={() => onSelect(item)}
          >
            <span className="flex w-6 shrink-0 items-center justify-center text-kb-ink-2 transition-colors duration-(--kb-dur-fast) group-aria-selected:text-kb-amber">
              <FileText aria-hidden="true" size={17} />
            </span>
            <span className="block text-[13px] font-medium">{item.label}</span>
          </button>
        ))
      )}
      <div className={commandHintsClass} aria-hidden="true">
        <span>↑ ↓ 选择</span>
        <span>↵ 引用</span>
      </div>
    </div>
  );
}
