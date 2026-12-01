import type { VirtualElement } from '@floating-ui/dom';
import {
  BarChart3,
  ChevronsUpDown,
  Code,
  Columns2,
  Columns3,
  FileCode,
  Gauge,
  GitCommitHorizontal,
  Heading1,
  Heading2,
  Heading3,
  Image,
  List,
  ListOrdered,
  ListTodo,
  MessageSquareExclamationPoint,
  Minus,
  PanelTop,
  Paperclip,
  PenTool,
  Pilcrow,
  Quote,
  Search,
  Sparkles,
  Table,
  Workflow,
} from 'lucide-react';
import { type ComponentType, Fragment } from 'react';

import type { EditorAiIntent } from '@dontskb/editor/browser/editor-ai-intents';
import { type SlashItem, type SlashItemId, slashItemCategoryLabels } from '@dontskb/editor';
import { useCommandMenuPosition } from './use-command-menu-position';

interface SlashMenuProps {
  items: SlashItem[];
  selectedIndex: number;
  anchor: VirtualElement;
  onSelect: (item: SlashItem, trigger?: HTMLElement) => void;
  aiIntents?: readonly EditorAiIntent[] | undefined;
  onSelectAiIntent?: ((intent: EditorAiIntent, trigger?: HTMLElement) => void) | undefined;
  query?: string;
}

const icons: Record<SlashItemId, ComponentType<{ 'aria-hidden': true; size: number }>> = {
  'ask-ai': Sparkles,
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
  'rich-chart': BarChart3,
  'rich-metrics': Gauge,
  'rich-timeline': GitCommitHorizontal,
  'rich-tabs': PanelTop,
  divider: Minus,
  image: Image,
  attachment: Paperclip,
};

export const commandMenuClass =
  'absolute z-40 box-border w-80 max-w-[calc(100vw-1rem)] max-h-[min(24rem,60vh)] overflow-y-auto rounded-kb-card border-0 bg-kb-surface p-1.5 font-kb-ui text-kb-fg shadow-kb-overlay motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]';
export const commandItemClass =
  'group grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-kb-menu-item border-0 bg-transparent px-2 py-1.5 text-left text-kb-fg transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover aria-selected:bg-kb-subtle aria-selected:text-kb-fg pointer-coarse:min-h-11';
export const commandQueryClass =
  'editor-command-query sticky top-0 z-10 flex items-center gap-2 border-b border-kb-line/55 bg-kb-surface px-2 py-2 text-[13px] text-kb-fg-muted [&>span]:min-w-0 [&>span]:flex-1 [&>span]:break-words [&>kbd]:rounded [&>kbd]:border-0 [&>kbd]:bg-kb-subtle [&>kbd]:px-1.5 [&>kbd]:py-0.5 [&>kbd]:font-kb-mono [&>kbd]:text-[10px]';
export const commandHintsClass =
  'flex justify-between border-t border-kb-line/55 px-2 py-1.5 text-[11px] text-kb-fg-muted';

export function SlashMenu({
  items,
  selectedIndex,
  anchor,
  onSelect,
  aiIntents,
  onSelectAiIntent,
  query = '',
}: SlashMenuProps) {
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
        <Search size={15} />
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
                <div className="px-2 pt-1.5 pb-0.5 text-[11px] font-medium text-kb-fg-muted">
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
                <span className="grid size-7 place-items-center rounded-kb-menu-item border-0 bg-kb-sidebar text-kb-fg-muted transition-colors duration-(--kb-dur-fast) group-aria-selected:bg-kb-surface group-aria-selected:text-kb-accent group-aria-selected:shadow-xs">
                  <Icon aria-hidden size={15} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] leading-snug font-medium">{item.label}</span>
                  <span className="block truncate text-[11.5px] leading-tight text-kb-fg-muted">
                    {item.description}
                  </span>
                </span>
                {item.shortcut ? (
                  <span
                    aria-hidden="true"
                    className="shrink-0 pl-1 font-mono text-[11px] text-kb-fg-faint group-aria-selected:text-kb-tint-fg/80"
                  >
                    {item.shortcut}
                  </span>
                ) : null}
              </button>
              {item.id === 'ask-ai' && aiIntents && aiIntents.length > 0 && onSelectAiIntent ? (
                <div
                  role="group"
                  aria-label="快捷 AI 意图"
                  className="mt-0.5 mb-1 flex flex-wrap gap-1 px-2 pt-0.5 pb-1"
                >
                  {aiIntents.map(intent => (
                    <button
                      key={intent.id}
                      type="button"
                      onPointerDown={event => event.preventDefault()}
                      onClick={event => onSelectAiIntent(intent, event.currentTarget)}
                      className="inline-flex h-6 cursor-pointer items-center rounded-md border border-kb-line bg-kb-subtle/60 px-2 text-[11px] font-medium text-kb-fg-muted transition-colors duration-(--kb-dur-fast) hover:border-kb-primary/35 hover:bg-kb-tint hover:text-kb-tint-fg"
                    >
                      {intent.label}
                    </button>
                  ))}
                </div>
              ) : null}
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
