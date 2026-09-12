import { EDITOR_COLORS } from '@dontskb/editor';
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CaretUpIcon,
  CodeIcon,
  EraserIcon,
  LinkSimpleIcon,
  MagnifyingGlassIcon,
  TextAaIcon,
  TextBIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
} from '@phosphor-icons/react';
import { type Editor, useEditorState } from '@tiptap/react';
import {
  createContext,
  type Dispatch,
  memo,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';
import { FindReplacePanel } from './find-replace-panel';
import { LinkPopover } from './link-popover';
import { ToolbarMenu as Menu } from './toolbar-menu';

export interface ToolbarBinding {
  editor: Editor;
  /**
   * Not read directly, but kept in the publish effect deps so the shell toolbar
   * re-renders when the editable prop flips. setEditable(editable, false)
   * emits no transaction, and a selection-only dispatch is not a reliable
   * render trigger for useEditorState subscribers.
   */
  enabled?: boolean | undefined;
  documentId?: string | undefined;
  isComposing: () => boolean;
  requestAsset: (kind: 'image' | 'attachment') => void;
}
export const EditorToolbarHost = createContext<Dispatch<SetStateAction<ToolbarBinding | null>> | null>(null);

/** Bind document commands to the persistent workspace toolbar; release them before unmount. */
export const FormatToolbar = memo(function FormatToolbar(props: ToolbarBinding) {
  const publish = useContext(EditorToolbarHost);
  const { editor, enabled, documentId, isComposing, requestAsset } = props;
  useLayoutEffect(() => {
    if (!publish) return;
    const binding = { editor, enabled, documentId, isComposing, requestAsset };
    publish(binding);
    return () => publish(current => (current === binding ? null : current));
  }, [publish, editor, enabled, documentId, isComposing, requestAsset]);
  return publish ? null : <FormatToolbarView binding={props} />;
});

export function FormatToolbarView({ binding }: { binding: ToolbarBinding | null }) {
  // Keep the editor bound in browse mode: format buttons stay disabled through
  // their own isEditable gates, and 交给助手 must remain available.
  const editor = binding?.editor ?? null;
  const commandEditor = binding?.enabled === false ? null : editor;
  const documentId = binding?.documentId;
  const isComposing = binding?.isComposing;
  const requestAsset = binding?.requestAsset;
  const [collapsed, setCollapsed] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  useLayoutEffect(() => {
    setLinkOpen(false);
    setFindOpen(false);
  }, [editor, commandEditor]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        commandEditor?.isEditable &&
        !commandEditor.isDestroyed &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'f' &&
        !event.isComposing &&
        !isComposing?.() &&
        (commandEditor.view.hasFocus() || document.activeElement?.closest('.editor-toolbar-host'))
      ) {
        event.preventDefault();
        setFindOpen(true);
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [commandEditor, isComposing]);
  useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? {
            editable: current.isEditable,
            selectionEmpty: current.state.selection.empty,
            heading: current.isActive('heading') ? current.getAttributes('heading').level : null,
            quote: current.isActive('blockquote'),
            table: current.isActive('table'),
            details: current.isActive('details'),
            link: current.isActive('link'),
            undo: current.can().undo(),
            redo: current.can().redo(),
            marks: ['bold', 'italic', 'underline', 'strike'].map(mark => [
              current.isActive(mark),
              current.can().toggleMark(mark),
            ]),
          }
        : null,
  });
  const run = (command: () => unknown) => {
    if (commandEditor?.isEditable && !commandEditor.isDestroyed && !isComposing?.()) {
      const applied = command();
      if (applied === true) editor?.view.focus();
    }
  };
  const button = (
    label: string,
    action: () => unknown,
    icon?: ReactNode,
    active?: boolean,
    disabled = false,
    className?: string,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled || !editor?.isEditable}
      className={className}
      onPointerDown={event => event.preventDefault()}
      onClick={() => run(action)}
    >
      {icon ?? label}
    </button>
  );
  const mark = (label: string, type: string, icon: ReactNode) =>
    button(
      label,
      () => editor?.chain().focus().toggleMark(type).run(),
      icon,
      editor?.isActive(type),
      !editor?.can().toggleMark(type),
    );
  const paragraphLabel = editor?.isActive('heading')
    ? `${editor?.getAttributes('heading').level} 级标题`
    : editor?.isActive('blockquote')
      ? '引用'
      : '正文';
  const selectionAction =
    documentId && editor && !editor.state.selection.empty ? (
      <button
        type="button"
        onPointerDown={event => event.preventDefault()}
        onClick={() => {
          if (!editor || isComposing?.()) return;
          const { from, to } = editor.state.selection;
          const text = editor.state.doc.textBetween(from, to, '\n');
          const blockIds: string[] = [];
          editor.state.doc.nodesBetween(from, to, node => {
            if (typeof node.attrs.blockId === 'string') blockIds.push(node.attrs.blockId);
          });
          window.dispatchEvent(
            new CustomEvent('dontskb:agent-context', {
              detail: { kind: 'selection', documentId, text, blockIds },
            }),
          );
        }}
      >
        交给助手
      </button>
    ) : null;
  if (!commandEditor)
    return selectionAction ? (
      <div className="format-toolbar format-toolbar-browse" role="group" aria-label="阅读工具">
        {selectionAction}
      </div>
    ) : null;
  const toolbar = (
    <div className={`format-toolbar${collapsed ? ' is-collapsed' : ''}`} role="group" aria-label="编辑工具栏">
      {collapsed ? (
        <button
          type="button"
          aria-label="展开编辑工具栏"
          title="展开编辑工具栏"
          onPointerDown={event => event.preventDefault()}
          onClick={() => setCollapsed(false)}
        >
          <TextAaIcon size={18} />
          编辑工具栏
        </button>
      ) : (
        <>
          {selectionAction}
          <div className="format-group">
            {button(
              '撤销',
              () => editor?.chain().focus().undo().run(),
              <ArrowCounterClockwiseIcon size={18} />,
              undefined,
              !editor?.can().undo(),
            )}
            {button(
              '重做',
              () => editor?.chain().focus().redo().run(),
              <ArrowClockwiseIcon size={18} />,
              undefined,
              !editor?.can().redo(),
            )}
          </div>
          <Menu editor={commandEditor} label={paragraphLabel}>
            {() => (
              <>
                {button(
                  '正文',
                  () => editor?.chain().focus().convertSelectedBlocks('paragraph').run(),
                  undefined,
                  undefined,
                  !editor?.can().convertSelectedBlocks('paragraph'),
                )}
                {[1, 2, 3].map(level => (
                  <span key={level}>
                    {button(
                      `${level} 级标题`,
                      () => editor?.chain().focus().convertSelectedBlocks('heading', level).run(),
                      undefined,
                      undefined,
                      !editor?.can().convertSelectedBlocks('heading', level),
                    )}
                  </span>
                ))}
                {button(
                  '引用',
                  () => editor?.chain().focus().convertSelectedBlocks('blockquote').run(),
                  undefined,
                  undefined,
                  !editor?.can().convertSelectedBlocks('blockquote'),
                )}
              </>
            )}
          </Menu>
          <div className="format-group">{mark('加粗', 'bold', <TextBIcon size={18} weight="bold" />)}</div>
          <Menu editor={commandEditor} label="对齐">
            {() => (
              <>
                {(['left', 'center', 'right'] as const).map((align, index) => (
                  <span key={align}>
                    {button(
                      ['左对齐', '居中对齐', '右对齐'][index]!,
                      () => editor?.chain().focus().setTextAlign(align).run(),
                      undefined,
                      editor?.isActive({ textAlign: align }),
                      !editor?.can().setTextAlign(align),
                    )}
                  </span>
                ))}
              </>
            )}
          </Menu>
          <Menu editor={commandEditor} label="颜色">
            {() => (
              <>
                <span className="format-section-label">文字颜色</span>
                {button('默认文字色', () => editor?.chain().focus().unsetMark('textColor').run())}
                <div className="format-colors">
                  {EDITOR_COLORS.map(color => (
                    <span key={color.name}>
                      {button(
                        `文字色：${color.name}`,
                        () => editor?.chain().focus().setMark('textColor', { color: color.text }).run(),
                        <span style={{ color: color.text }}>A</span>,
                        editor?.isActive('textColor', { color: color.text }),
                      )}
                    </span>
                  ))}
                </div>
                <span className="format-section-label">背景高亮</span>
                {button('无背景高亮', () => editor?.chain().focus().unsetHighlight().run())}
                <div className="format-colors">
                  {EDITOR_COLORS.map(color => (
                    <span key={color.name}>
                      {button(
                        `高亮：${color.name}`,
                        () => editor?.chain().focus().setHighlight({ color: color.background }).run(),
                        <span style={{ backgroundColor: color.background }}>A</span>,
                        editor?.isActive('highlight', { color: color.background }),
                      )}
                    </span>
                  ))}
                </div>
              </>
            )}
          </Menu>
          <div className="format-link">
            {button(
              '添加或编辑链接',
              () => setLinkOpen(value => !value),
              <LinkSimpleIcon size={18} />,
              editor?.isActive('link'),
            )}
            {commandEditor ? <LinkPopover editor={commandEditor} open={linkOpen} onOpenChange={setLinkOpen} /> : null}
          </div>
          <Menu editor={commandEditor} label="列表">
            {() => (
              <>
                {button(
                  '无序列表',
                  () => editor?.chain().focus().convertSelectedBlocks('bulletList').run(),
                  undefined,
                  undefined,
                  !editor?.can().convertSelectedBlocks('bulletList'),
                )}
                {button(
                  '有序列表',
                  () => editor?.chain().focus().convertSelectedBlocks('orderedList').run(),
                  undefined,
                  undefined,
                  !editor?.can().convertSelectedBlocks('orderedList'),
                )}
                {button(
                  '待办列表',
                  () => editor?.chain().focus().convertSelectedBlocks('taskList').run(),
                  undefined,
                  undefined,
                  !editor?.can().convertSelectedBlocks('taskList'),
                )}
                {button(
                  '增加缩进',
                  () =>
                    editor
                      ?.chain()
                      .focus()
                      .sinkListItem(editor?.isActive('taskItem') ? 'taskItem' : 'listItem')
                      .run(),
                  undefined,
                  undefined,
                  !editor?.can().sinkListItem(editor?.isActive('taskItem') ? 'taskItem' : 'listItem'),
                )}
                {button(
                  '减少缩进',
                  () =>
                    editor
                      ?.chain()
                      .focus()
                      .liftListItem(editor?.isActive('taskItem') ? 'taskItem' : 'listItem')
                      .run(),
                  undefined,
                  undefined,
                  !editor?.can().liftListItem(editor?.isActive('taskItem') ? 'taskItem' : 'listItem'),
                )}
              </>
            )}
          </Menu>
          <Menu editor={commandEditor} label="插入">
            {() => (
              <>
                {button('Draw.io 图表', () => editor?.chain().focus().insertContent({ type: 'diagram' }).run())}
                {button(
                  '双列排版',
                  () => editor?.chain().focus().setColumns(2).run(),
                  undefined,
                  undefined,
                  !editor?.can().setColumns(2),
                )}
                {button(
                  '三列排版',
                  () => editor?.chain().focus().setColumns(3).run(),
                  undefined,
                  undefined,
                  !editor?.can().setColumns(3),
                )}
                {button(
                  '插入折叠块',
                  () => editor?.chain().focus().setDetails().run(),
                  undefined,
                  undefined,
                  !editor?.can().setDetails(),
                )}
                {button(
                  '插入表格',
                  () => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
                  undefined,
                  undefined,
                  !editor?.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
                )}
                {button('插入图片', () => {
                  editor?.commands.focus();
                  requestAsset?.('image');
                })}
                {button('插入附件', () => {
                  editor?.commands.focus();
                  requestAsset?.('attachment');
                })}
                {button(
                  '插入代码块',
                  () => editor?.chain().focus().setCodeBlock().run(),
                  undefined,
                  undefined,
                  !editor?.can().setCodeBlock(),
                )}
                {button(
                  '插入 Mermaid',
                  () => editor?.chain().focus().setCodeBlock({ language: 'mermaid' }).run(),
                  undefined,
                  undefined,
                  !editor?.can().setCodeBlock({ language: 'mermaid' }),
                )}
                {button(
                  '插入提示块',
                  () => editor?.chain().focus().wrapIn('callout', { kind: 'note' }).run(),
                  undefined,
                  undefined,
                  !editor?.can().wrapIn('callout', { kind: 'note' }),
                )}
                {button(
                  '插入分隔线',
                  () => editor?.chain().focus().setHorizontalRule().run(),
                  undefined,
                  undefined,
                  !editor?.can().setHorizontalRule(),
                )}
              </>
            )}
          </Menu>
          {editor?.isActive('table') ? (
            <Menu editor={commandEditor} label="表格操作">
              {() => (
                <>
                  {button(
                    '合并单元格',
                    () => editor?.chain().focus().mergeCells().run(),
                    undefined,
                    undefined,
                    !editor?.can().mergeCells(),
                  )}
                  {button(
                    '拆分单元格',
                    () => editor?.chain().focus().splitCell().run(),
                    undefined,
                    undefined,
                    !editor?.can().splitCell(),
                  )}
                  {button(
                    '上方插入行',
                    () => editor?.chain().focus().addRowBefore().run(),
                    undefined,
                    undefined,
                    !editor?.can().addRowBefore(),
                  )}
                  {button(
                    '下方插入行',
                    () => editor?.chain().focus().addRowAfter().run(),
                    undefined,
                    undefined,
                    !editor?.can().addRowAfter(),
                  )}
                  {button(
                    '左侧插入列',
                    () => editor?.chain().focus().addColumnBefore().run(),
                    undefined,
                    undefined,
                    !editor?.can().addColumnBefore(),
                  )}
                  {button(
                    '右侧插入列',
                    () => editor?.chain().focus().addColumnAfter().run(),
                    undefined,
                    undefined,
                    !editor?.can().addColumnAfter(),
                  )}
                </>
              )}
            </Menu>
          ) : null}
          {editor?.isActive('details') ? (
            <Menu editor={commandEditor} label="折叠块操作">
              {() => (
                <>
                  {button(
                    '取消折叠，保留内容',
                    () => editor?.chain().focus().unsetDetails().run(),
                    undefined,
                    undefined,
                    !editor?.can().unsetDetails(),
                  )}
                </>
              )}
            </Menu>
          ) : null}
          <Menu editor={commandEditor} label="更多">
            {() => (
              <>
                {mark(
                  '斜体',
                  'italic',
                  <>
                    <TextItalicIcon size={18} />
                    斜体
                  </>,
                )}
                {mark(
                  '下划线',
                  'underline',
                  <>
                    <TextUnderlineIcon size={18} />
                    下划线
                  </>,
                )}
                {mark(
                  '行内代码',
                  'code',
                  <>
                    <CodeIcon size={18} />
                    行内代码
                  </>,
                )}
                {mark(
                  '删除线',
                  'strike',
                  <>
                    <TextStrikethroughIcon size={18} />
                    删除线
                  </>,
                )}
                {button(
                  '清除文字格式',
                  () => editor?.chain().focus().unsetAllMarks().run(),
                  <>
                    <EraserIcon size={18} />
                    清除文字格式
                  </>,
                )}
                {button(
                  '查找替换',
                  () => setFindOpen(value => !value),
                  <>
                    <MagnifyingGlassIcon size={18} />
                    查找替换
                  </>,
                  findOpen,
                )}
                <p className="format-shortcuts">
                  ⌘ / Ctrl + B 加粗
                  <br />⌘ / Ctrl + I 斜体
                  <br />⌘ / Ctrl + U 下划线
                  <br />⌘ / Ctrl + Z 撤销
                  <br />⌘ / Ctrl + A 逐级全选：当前块 → 父块 → 正文
                  <br />
                  输入 / 插入内容
                </p>
                {button(
                  '收起编辑工具栏',
                  () => setCollapsed(true),
                  <>
                    <CaretUpIcon size={18} />
                    收起工具栏
                  </>,
                )}
              </>
            )}
          </Menu>
        </>
      )}
    </div>
  );
  const controls = (
    <>
      {toolbar}
      {findOpen && commandEditor && isComposing ? (
        <FindReplacePanel editor={commandEditor} isComposing={isComposing} onClose={() => setFindOpen(false)} />
      ) : null}
    </>
  );
  return controls;
}
