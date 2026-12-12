import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button as ToolbarButton } from '@dontskb/ui/kit/button';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { CellSelection } from '@tiptap/pm/tables';
import { type Editor, useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import {
  BetweenHorizontalStart,
  BetweenVerticalStart,
  Columns3,
  Ellipsis,
  Rows3,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export function TableToolbar({ editor, isComposing }: { editor: Editor; isComposing: () => boolean }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const morePanel = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  useEditorState({
    editor,
    selector: ({ editor: current }) => ({ from: current.state.selection.from, size: current.state.doc.content.size }),
  });
  useEffect(() => {
    const close = () => {
      if (more.current) more.current.open = false;
    };
    editor.on('selectionUpdate', close);
    return () => {
      editor.off('selectionUpdate', close);
    };
  }, [editor]);
  useEffect(() => {
    const anchor = more.current?.querySelector('summary');
    const panel = morePanel.current;
    if (!moreOpen || !anchor || !panel) return;
    let active = true;
    const cleanup = autoUpdate(anchor, panel, () => {
      void computePosition(anchor, panel, {
        // Keep both coordinates relative to <details>, including inside a blurred toolbar in WebKit.
        strategy: 'absolute',
        placement: 'bottom-end',
        middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (!active) return;
        Object.assign(panel.style, { left: `${x}px`, top: `${y}px` });
        panel.toggleAttribute('data-positioned', true);
      });
    });
    return () => {
      active = false;
      cleanup();
      panel.removeAttribute('data-positioned');
    };
  }, [moreOpen]);
  const actions = [
    ['下方插入行', '＋ 行', 'addRowAfter'],
    ['右侧插入列', '＋ 列', 'addColumnAfter'],
    ['合并单元格', '合并单元格', 'mergeCells'],
    ['拆分单元格', '拆分单元格', 'splitCell'],
    ['上方插入行', '上方插入行', 'addRowBefore'],
    ['左侧插入列', '左侧插入列', 'addColumnBefore'],
    ['切换表头行', '切换表头行', 'toggleHeaderRow'],
    ['切换表头列', '切换表头列', 'toggleHeaderColumn'],
    ['删除当前行', '删除当前行', 'deleteRow'],
    ['删除当前列', '删除当前列', 'deleteColumn'],
    ['删除表格', '删除表格', 'deleteTable'],
  ] as const;
  const icons = {
    addRowAfter: BetweenHorizontalStart,
    addRowBefore: BetweenHorizontalStart,
    addColumnAfter: BetweenVerticalStart,
    addColumnBefore: BetweenVerticalStart,
    mergeCells: TableCellsMerge,
    splitCell: TableCellsSplit,
    toggleHeaderRow: Rows3,
    toggleHeaderColumn: Columns3,
    deleteRow: Trash2,
    deleteColumn: Trash2,
    deleteTable: Trash2,
  };
  const button = ([label, , command]: (typeof actions)[number]) => (
    <ToolbarButton
      variant="ghost"
      size="sm"
      key={label}
      type="button"
      aria-label={label}
      disabled={!editor.can()[command]()}
      className={`h-7 justify-start rounded-full px-2.5 text-[12.5px] ${command.startsWith('delete') ? 'text-kb-danger hover:bg-kb-danger-tint hover:text-kb-danger' : 'text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink'}`}
      title={label}
      onPointerDown={event => event.preventDefault()}
      onClick={() => {
        if (editor.isEditable && !isComposing()) {
          editor.chain().focus()[command]().run();
          editor.view.focus();
        }
        if (more.current) more.current.open = false;
      }}
    >
      {(() => {
        const Icon = icons[command];
        return <Icon size={16} aria-hidden />;
      })()}
      {label}
    </ToolbarButton>
  );
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="tableControls"
      className="table-toolbar flex max-w-[calc(100vw-24px)] items-center gap-0.5 rounded-full kb-glass-chrome [--kb-elevation:var(--kb-shadow-overlay)] p-1 font-kb-ui text-kb-ink kb-content-enter transition-none"
      updateDelay={0}
      aria-label="表格操作"
      role="group"
      shouldShow={({ editor: current, view, element }) =>
        current.isEditable &&
        current.isActive('table') &&
        (current.state.selection.empty || current.state.selection instanceof CellSelection) &&
        !isComposing() &&
        (view.hasFocus() || element.contains(document.activeElement))
      }
      options={{ placement: 'bottom', offset: 12 }}
    >
      {actions.slice(0, 2).map(button)}
      <details
        className="relative"
        ref={more}
        onToggle={event => setMoreOpen(event.currentTarget.open)}
        onKeyDown={event => {
          if (isImeComposing(event)) return;
          if (event.key === 'Escape' && more.current?.open) {
            event.preventDefault();
            event.stopPropagation();
            more.current.open = false;
            more.current.querySelector('summary')?.focus();
          }
        }}
      >
        <summary
          aria-label="更多表格操作"
          className="flex h-7 cursor-pointer list-none items-center gap-1 rounded-full px-2.5 text-[12.5px] text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden"
        >
          <Ellipsis size={16} aria-hidden />
          更多
        </summary>
        <div
          ref={morePanel}
          className="table-more-actions invisible absolute grid max-h-[min(18rem,45vh)] w-44 gap-0.5 overflow-auto rounded-kb-panel kb-glass-chrome [--kb-elevation:var(--kb-shadow-overlay)] p-1.5 font-kb-ui text-kb-ink transition-none data-[positioned]:visible data-[positioned]:kb-content-enter [&>button]:rounded-kb-ribbon"
        >
          {actions.slice(2, 8).map(button)}
          <div role="separator" className="my-1 h-[0.5px] bg-kb-hairline" />
          {actions.slice(8).map(button)}
        </div>
      </details>
    </BubbleMenu>
  );
}
