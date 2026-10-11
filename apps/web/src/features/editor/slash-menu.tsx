import type { VirtualElement } from '@floating-ui/dom';
import {
  CaretRightIcon,
  CodeBlockIcon,
  ColumnsIcon,
  FileIcon,
  FlowArrowIcon,
  ImageIcon,
  LightbulbIcon,
  ListBulletsIcon,
  ListChecksIcon,
  ListNumbersIcon,
  MagnifyingGlassIcon,
  MinusIcon,
  QuotesIcon,
  TableIcon,
  TextHOneIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextTIcon,
} from '@phosphor-icons/react';
import { type ComponentType, Fragment } from 'react';

import { type SlashItem, type SlashItemId, slashItemCategoryLabels } from './slash-items';
import './structure-fidelity.css';
import { useCommandMenuPosition } from './use-command-menu-position';

interface SlashMenuProps {
  items: SlashItem[];
  selectedIndex: number;
  anchor: VirtualElement;
  onSelect: (item: SlashItem, trigger?: HTMLElement) => void;
  query?: string;
}

const icons: Record<SlashItemId, ComponentType<{ 'aria-hidden': true; size: number }>> = {
  html: CodeBlockIcon,
  diagram: FlowArrowIcon,
  'columns-2': ColumnsIcon,
  'columns-3': ColumnsIcon,
  details: CaretRightIcon,
  table: TableIcon,
  paragraph: TextTIcon,
  'heading-1': TextHOneIcon,
  'heading-2': TextHTwoIcon,
  'heading-3': TextHThreeIcon,
  'bullet-list': ListBulletsIcon,
  'ordered-list': ListNumbersIcon,
  'task-list': ListChecksIcon,
  quote: QuotesIcon,
  callout: LightbulbIcon,
  'code-block': CodeBlockIcon,
  divider: MinusIcon,
  image: ImageIcon,
  attachment: FileIcon,
};

export function SlashMenu({ items, selectedIndex, anchor, onSelect, query = '' }: SlashMenuProps) {
  const ref = useCommandMenuPosition(anchor, selectedIndex);
  return (
    <div
      id="slash-menu"
      ref={ref}
      className="slash-menu"
      role="listbox"
      aria-label="插入块"
      aria-activedescendant={items[selectedIndex] === undefined ? undefined : `slash-item-${items[selectedIndex].id}`}
      style={{ visibility: 'hidden' }}
    >
      <div className="editor-command-query" aria-hidden="true">
        <MagnifyingGlassIcon size={16} />
        <span>{query ? `/${query}` : '搜索内容块…'}</span>
        <kbd>Esc</kbd>
      </div>
      {items.length === 0 ? (
        <div className="slash-menu-empty" role="status">
          没有找到匹配的内容块
        </div>
      ) : (
        items.map((item, index) => {
          const Icon = icons[item.id];
          return (
            <Fragment key={item.id}>
              {items[index - 1]?.category === item.category ? null : (
                <div className="slash-menu-label">{slashItemCategoryLabels[item.category]}</div>
              )}
              <button
                className="slash-menu-item"
                id={`slash-item-${item.id}`}
                type="button"
                role="option"
                aria-selected={index === selectedIndex}
                onPointerDown={event => event.preventDefault()}
                onClick={event => onSelect(item, event.currentTarget)}
              >
                <span className="slash-menu-icon">
                  <Icon aria-hidden size={18} />
                </span>
                <span>
                  <span className="slash-menu-item-label">{item.label}</span>
                  <span className="slash-menu-item-description">{item.description}</span>
                </span>
              </button>
            </Fragment>
          );
        })
      )}
      <div className="editor-command-hints" aria-hidden="true">
        <span>↑ ↓ 选择</span>
        <span>↵ 插入</span>
      </div>
    </div>
  );
}
