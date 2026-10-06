import { ToolbarButton } from '../../ui/toolbar-button';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { CellSelection } from '@tiptap/pm/tables';
import { type Editor, useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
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
        strategy: 'fixed',
        placement: 'bottom-end',
        middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (active) Object.assign(panel.style, { left: `${x}px`, top: `${y}px` });
      });
    });
    return () => {
      active = false;
      cleanup();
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
  const button = ([label, text, command]: (typeof actions)[number]) => (
    <ToolbarButton
      key={label}
      type="button"
      aria-label={label}
      disabled={!editor.can()[command]()}
      className={command.startsWith('delete') ? 'table-action-danger' : undefined}
      onPointerDown={event => event.preventDefault()}
      onClick={() => {
        if (editor.isEditable && !isComposing()) {
          editor.chain().focus()[command]().run();
          editor.view.focus();
        }
        if (more.current) more.current.open = false;
      }}
    >
      {text}
    </ToolbarButton>
  );
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="tableControls"
      className="table-toolbar"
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
        ref={more}
        onToggle={event => setMoreOpen(event.currentTarget.open)}
        onKeyDown={event => {
          if (event.key === 'Escape' && more.current?.open) {
            event.preventDefault();
            event.stopPropagation();
            more.current.open = false;
            more.current.querySelector('summary')?.focus();
          }
        }}
      >
        <summary aria-label="更多表格操作">更多</summary>
        <div ref={morePanel} className="table-more-actions">
          {actions.slice(2).map(button)}
        </div>
      </details>
    </BubbleMenu>
  );
}
