import type { Editor } from '@tiptap/core';
import BubbleMenu from '@tiptap/extension-bubble-menu';
import { closeHistory } from '@tiptap/pm/history';
import { CellSelection } from '@tiptap/pm/tables';
import { isImeComposing } from '@dontskb/editor/browser/ime';

const actions = [
  ['addRowAfter', '下方插入行', '＋ 行'],
  ['addColumnAfter', '右侧插入列', '＋ 列'],
  ['mergeCells', '合并单元格'],
  ['splitCell', '拆分单元格'],
  ['addRowBefore', '上方插入行'],
  ['addColumnBefore', '左侧插入列'],
  ['toggleHeaderRow', '切换表头行'],
  ['toggleHeaderColumn', '切换表头列'],
  ['deleteRow', '删除当前行'],
  ['deleteColumn', '删除当前列'],
  ['deleteTable', '删除表格'],
] as const;

export function bindTableToolbar(editor: () => Editor | undefined, isComposing: () => boolean) {
  const group = document.createElement('div');
  group.className = 'table-toolbar';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '表格操作');
  const more = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = '更多';
  summary.setAttribute('aria-label', '更多表格操作');
  const menu = document.createElement('div');
  menu.className = 'table-toolbar-more';
  more.append(summary, menu);
  const buttons = actions.map(([command, label, short], index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.textContent = short ?? label;
    if (command.startsWith('delete')) button.classList.add('danger');
    button.addEventListener('pointerdown', event => event.preventDefault());
    button.addEventListener('click', () => {
      const current = editor();
      if (!current?.isEditable || isComposing() || !current.can()[command]()) return;
      const chain = current
        .chain()
        .focus()
        .command(({ tr }) => {
          closeHistory(tr);
          return true;
        });
      chain[command]().run();
      current.view.dispatch(closeHistory(current.state.tr).setMeta('addToHistory', false));
      current.view.focus();
      more.open = false;
    });
    (index < 2 ? group : menu).append(button);
    return button;
  });
  group.append(more);
  more.addEventListener('keydown', event => {
    if (isImeComposing(event) || event.key !== 'Escape' || !more.open) return;
    event.preventDefault();
    event.stopPropagation();
    more.open = false;
    summary.focus();
  });

  function refresh() {
    const current = editor();
    if (!current?.isEditable || !current.isActive('table')) return;
    const allowed = current.can();
    actions.forEach(([command], index) => (buttons[index].disabled = !allowed[command]()));
  }

  return {
    extension: BubbleMenu.configure({
      element: group,
      pluginKey: 'tableControls',
      updateDelay: 0,
      shouldShow: ({ editor, view }) =>
        editor.isEditable &&
        editor.isActive('table') &&
        (editor.state.selection.empty || editor.state.selection instanceof CellSelection) &&
        !isComposing() &&
        (view.hasFocus() || group.contains(document.activeElement)),
      options: {
        placement: 'bottom',
        offset: 12,
        onShow: refresh,
        onHide: () => (more.open = false),
      },
    }),
    refresh,
  };
}
