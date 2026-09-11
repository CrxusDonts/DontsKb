import {
  CaretRight,
  Columns,
  FlowArrow,
  Table,
  File,
  Image,
  CodeBlock,
  Lightbulb,
  ListBullets,
  ListChecks,
  ListNumbers,
  Minus,
  Quotes,
  TextHOne,
  TextHThree,
  TextHTwo,
  TextT,
} from '@phosphor-icons/react';
import { Fragment, type ComponentType } from 'react';

import { slashItemCategoryLabels, type SlashItem, type SlashItemId } from './slash-items';

interface SlashMenuProps {
  items: SlashItem[];
  selectedIndex: number;
  position: { left: number; top: number };
  onSelect: (item: SlashItem) => void;
}

const icons: Record<SlashItemId, ComponentType<{ 'aria-hidden': true; size: number }>> = {
  diagram: FlowArrow,
  'columns-2': Columns,
  'columns-3': Columns,
  details: CaretRight,
  table: Table,
  paragraph: TextT,
  'heading-1': TextHOne,
  'heading-2': TextHTwo,
  'heading-3': TextHThree,
  'bullet-list': ListBullets,
  'ordered-list': ListNumbers,
  'task-list': ListChecks,
  quote: Quotes,
  callout: Lightbulb,
  'code-block': CodeBlock,
  divider: Minus,
  image: Image,
  attachment: File,
};

export function SlashMenu({ items, selectedIndex, position, onSelect }: SlashMenuProps) {
  return (
    <div
      id="slash-menu"
      className="slash-menu"
      role="listbox"
      aria-label="插入块"
      aria-activedescendant={items[selectedIndex] === undefined ? undefined : `slash-item-${items[selectedIndex].id}`}
      style={{ left: position.left, top: position.top }}
    >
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
                onClick={() => onSelect(item)}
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
    </div>
  );
}
