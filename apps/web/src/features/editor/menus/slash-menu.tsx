import type { VirtualElement } from '@floating-ui/dom';
import {
  ChevronsUpDown,
  Code,
  Columns2,
  Columns3,
  FileCode,
  Heading1,
  Heading2,
  Heading3,
  Image,
  List,
  ListOrdered,
  ListTodo,
  MessageSquareExclamationPoint,
  Minus,
  Paperclip,
  PenTool,
  Pilcrow,
  Quote,
  Search,
  Table,
  Workflow,
} from 'lucide-react';
import { type ComponentType, Fragment } from 'react';

import { type SlashItem, type SlashItemId, slashItemCategoryLabels } from './slash-items';
import { useCommandMenuPosition } from './use-command-menu-position';

interface SlashMenuProps {
  items: SlashItem[];
  selectedIndex: number;
  anchor: VirtualElement;
  onSelect: (item: SlashItem, trigger?: HTMLElement) => void;
  query?: string;
}

const icons: Record<SlashItemId, ComponentType<{ 'aria-hidden': true; size: number }>> = {
  html: FileCode,
  diagram: PenTool,
  'columns-2': Columns2,
  'columns-3': Columns3,
  details: ChevronsUpDown,
  table: Table,
  paragraph: Pilcrow,
  'heading-1': Heading1,
  'heading-2': Heading2,
  'heading-3': Heading3,
  'bullet-list': List,
  'ordered-list': ListOrdered,
  'task-list': ListTodo,
  quote: Quote,
  callout: MessageSquareExclamationPoint,
  'code-block': Code,
  mermaid: Workflow,
  divider: Minus,
  image: Image,
  attachment: Paperclip,
};

export const commandMenuClass =
  'kb-glass absolute z-40 box-border w-80 max-w-[calc(100vw-1rem)] max-h-[min(24rem,60vh)] overflow-y-auto rounded-kb-card border border-kb-line p-1.5 font-kb-ui text-kb-fg shadow-kb-overlay motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]';
export const commandItemClass =
  'group grid w-full cursor-pointer grid-cols-[2rem_minmax(0,1fr)] items-center gap-2 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left text-kb-fg transition-colors duration-(--kb-dur-fast) hover:bg-kb-tint aria-selected:bg-kb-tint aria-selected:text-kb-tint-fg pointer-coarse:min-h-11';
export const commandQueryClass =
  'editor-command-query sticky top-0 z-10 flex items-center gap-2 border-b border-kb-line bg-kb-overlay px-2 py-2.5 text-[13px] text-kb-fg-muted [&>span]:min-w-0 [&>span]:flex-1 [&>span]:break-words [&>kbd]:rounded [&>kbd]:border [&>kbd]:border-kb-line [&>kbd]:px-1 [&>kbd]:text-[10px]';
export const commandHintsClass = 'flex justify-between border-t border-kb-line p-2 text-[11px] text-kb-fg-muted';

export function SlashMenu({ items, selectedIndex, anchor, onSelect, query = '' }: SlashMenuProps) {
  const ref = useCommandMenuPosition(anchor, selectedIndex);
  return (
    <div
      id="slash-menu"
      ref={ref}
      className={commandMenuClass}
      role="listbox"
      aria-label="插入块"
      aria-activedescendant={items[selectedIndex] === undefined ? undefined : `slash-item-${items[selectedIndex].id}`}
      style={{ visibility: 'hidden' }}
    >
      <div className={commandQueryClass} aria-hidden="true">
        <Search size={16} />
        <span>{query ? `/${query}` : '搜索内容块…'}</span>
        <kbd>Esc</kbd>
      </div>
      {items.length === 0 ? (
        <div className="p-4 text-center text-[13px] text-kb-fg-muted" role="status">
          没有找到匹配的内容块
        </div>
      ) : (
        items.map((item, index) => {
          const Icon = icons[item.id];
          return (
            <Fragment key={item.id}>
              {items[index - 1]?.category === item.category ? null : (
                <div className="px-2 py-1.5 text-xs font-medium text-kb-fg-muted">
                  {slashItemCategoryLabels[item.category]}
                </div>
              )}
              <button
                className={commandItemClass}
                id={`slash-item-${item.id}`}
                type="button"
                role="option"
                aria-selected={index === selectedIndex}
                onPointerDown={event => event.preventDefault()}
                onClick={event => onSelect(item, event.currentTarget)}
              >
                <span className="grid size-8 place-items-center rounded-lg border border-kb-line bg-kb-subtle text-kb-fg-muted transition-colors duration-(--kb-dur-fast) group-aria-selected:border-kb-primary/25 group-aria-selected:bg-kb-surface group-aria-selected:text-kb-primary">
                  <Icon aria-hidden size={18} />
                </span>
                <span>
                  <span className="block text-[13px] font-medium">{item.label}</span>
                  <span className="block text-xs text-kb-fg-muted">{item.description}</span>
                </span>
              </button>
            </Fragment>
          );
        })
      )}
      <div className={commandHintsClass} aria-hidden="true">
        <span>↑ ↓ 选择</span>
        <span>↵ 插入</span>
      </div>
    </div>
  );
}
