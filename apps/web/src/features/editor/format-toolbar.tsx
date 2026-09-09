import { EDITOR_COLORS } from '@dontskb/editor';
import { ArrowCounterClockwise, ArrowClockwise, TextB, TextItalic, TextUnderline, TextStrikethrough, Code, LinkSimple, CaretUp, TextAa, Eraser, MagnifyingGlass } from '@phosphor-icons/react';
import { type Editor, useEditorState } from '@tiptap/react';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FindReplacePanel } from './find-replace-panel';
import { LinkPopover } from './link-popover';

export const EditorToolbarHost = createContext<HTMLElement | null>(null);
function Menu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const anchor = ref.current?.querySelector('summary');
    const floating = panel.current;
    if (!open || !anchor || !floating) return;
    let active = true;
    const cleanup = autoUpdate(anchor, floating, () => {
      void computePosition(anchor, floating, { strategy: 'fixed', placement: 'bottom-start', middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })] })
        .then(({ x, y }) => { if (active) Object.assign(floating.style, { left: `${x}px`, top: `${y}px` }); });
    });
    const outside = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) ref.current!.open = false; };
    document.addEventListener('pointerdown', outside);
    return () => { active = false; cleanup(); document.removeEventListener('pointerdown', outside); };
  }, [open]);
  return <details ref={ref} className="format-menu" onToggle={event => { setOpen(event.currentTarget.open); if (event.currentTarget.open) { for (const other of event.currentTarget.closest('.format-toolbar')?.querySelectorAll<HTMLDetailsElement>('.format-menu[open]') ?? []) { if (other !== event.currentTarget) other.open = false; } } }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); ref.current!.open = false; ref.current?.querySelector('summary')?.focus(); }
  }}><summary>{label}<span aria-hidden> ▾</span></summary><div ref={panel} className="format-menu-panel" onClick={event => {
    if ((event.target as Element).closest('button') && !(event.target as Element).closest('button:disabled')) ref.current!.open = false;
  }}>{children}</div></details>;
}
export function FormatToolbar({ editor, isComposing, requestAsset, documentId }: {
  editor: Editor;
  documentId?: string | undefined; isComposing: () => boolean; requestAsset: (kind: 'image' | 'attachment') => void;
}) {
  const host = useContext(EditorToolbarHost);
  const [collapsed, setCollapsed] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'f'
        && !event.isComposing && !isComposing()
        && (editor.view.hasFocus() || host?.contains(document.activeElement))) {
        event.preventDefault(); setFindOpen(true);
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [editor, host, isComposing]);
  useEditorState({ editor, selector: ({ editor: current }) => ({ selection: current.state.selection, doc: current.state.doc, marks: current.state.storedMarks }) });
  const run = (command: () => unknown) => { if (editor.isEditable && !isComposing()) { const applied = command(); if (applied === true) editor.view.focus(); } };
  const button = (label: string, action: () => unknown, icon?: ReactNode, active?: boolean, disabled = false, className?: string) =>
    <button type="button" aria-label={label} title={label} aria-pressed={active} disabled={disabled || !editor.isEditable}
      className={className} onPointerDown={event => event.preventDefault()} onClick={() => run(action)}>{icon ?? label}</button>;
  const mark = (label: string, type: string, icon: ReactNode) => button(label, () => editor.chain().focus().toggleMark(type).run(), icon, editor.isActive(type), !editor.can().toggleMark(type));
  const paragraphLabel = editor.isActive('heading') ? `${editor.getAttributes('heading').level} 级标题` : editor.isActive('blockquote') ? '引用' : '正文';
  const toolbar = <div className={`format-toolbar${collapsed ? ' is-collapsed' : ''}`} role="group" aria-label="编辑工具栏">
    {collapsed ? button('展开编辑工具栏', () => setCollapsed(false), <><TextAa size={18} />编辑工具栏</>) : <>
      {documentId && !editor.state.selection.empty ? <button type="button" onPointerDown={event => event.preventDefault()} onClick={() => {
        if (isComposing()) return;
        const { from, to } = editor.state.selection;
        const text = editor.state.doc.textBetween(from, to, '\n');
        const blockIds: string[] = [];
        editor.state.doc.nodesBetween(from, to, node => { if (typeof node.attrs.blockId === 'string') blockIds.push(node.attrs.blockId); });
        window.dispatchEvent(new CustomEvent('dontskb:agent-context', { detail: { kind: 'selection', documentId, text, blockIds } }));
      }}>交给助手</button> : null}
      <div className="format-group">
        {button('撤销', () => editor.chain().focus().undo().run(), <ArrowCounterClockwise size={18} />, undefined, !editor.can().undo())}
        {button('重做', () => editor.chain().focus().redo().run(), <ArrowClockwise size={18} />, undefined, !editor.can().redo())}
      </div>
      <Menu label={paragraphLabel}>
        {button('正文', () => editor.chain().focus().convertSelectedBlocks('paragraph').run(), undefined, undefined, !editor.can().convertSelectedBlocks('paragraph'))}
        {[1, 2, 3].map(level => <span key={level}>{button(`${level} 级标题`, () => editor.chain().focus().convertSelectedBlocks('heading', level).run(), undefined, undefined, !editor.can().convertSelectedBlocks('heading', level))}</span>)}
        {button('引用', () => editor.chain().focus().convertSelectedBlocks('blockquote').run(), undefined, undefined, !editor.can().convertSelectedBlocks('blockquote'))}
      </Menu>
      <div className="format-group">
        {mark('加粗', 'bold', <TextB size={18} weight="bold" />)}
        {mark('斜体', 'italic', <TextItalic size={18} />)}
        {mark('下划线', 'underline', <TextUnderline size={18} />)}
        <span className="format-wide">{mark('删除线', 'strike', <TextStrikethrough size={18} />)}</span>
      </div>
      <Menu label="对齐">
        {(['left', 'center', 'right'] as const).map((align, index) => <span key={align}>{button(['左对齐', '居中对齐', '右对齐'][index]!, () => editor.chain().focus().setTextAlign(align).run(), undefined, editor.isActive({ textAlign: align }), !editor.can().setTextAlign(align))}</span>)}
      </Menu>
      <Menu label="颜色">
        <span className="format-section-label">文字颜色</span>
        {button('默认文字色', () => editor.chain().focus().unsetMark('textColor').run())}
        <div className="format-colors">{EDITOR_COLORS.map(color => <span key={color.name}>{button(`文字色：${color.name}`, () => editor.chain().focus().setMark('textColor', { color: color.text }).run(), <span style={{ color: color.text }}>A</span>, editor.isActive('textColor', { color: color.text }))}</span>)}</div>
        <span className="format-section-label">背景高亮</span>
        {button('无背景高亮', () => editor.chain().focus().unsetHighlight().run())}
        <div className="format-colors">{EDITOR_COLORS.map(color => <span key={color.name}>{button(`高亮：${color.name}`, () => editor.chain().focus().setHighlight({ color: color.background }).run(), <span style={{ backgroundColor: color.background }}>A</span>, editor.isActive('highlight', { color: color.background }))}</span>)}</div>
      </Menu>
      <div className="format-link">
        {button('添加或编辑链接', () => setLinkOpen(value => !value), <LinkSimple size={18} />, editor.isActive('link'))}
        <LinkPopover editor={editor} open={linkOpen} onOpenChange={setLinkOpen} />
      </div>
      <Menu label="列表">
        {button('无序列表', () => editor.chain().focus().convertSelectedBlocks('bulletList').run(), undefined, undefined, !editor.can().convertSelectedBlocks('bulletList'))}
        {button('有序列表', () => editor.chain().focus().convertSelectedBlocks('orderedList').run(), undefined, undefined, !editor.can().convertSelectedBlocks('orderedList'))}
        {button('待办列表', () => editor.chain().focus().convertSelectedBlocks('taskList').run(), undefined, undefined, !editor.can().convertSelectedBlocks('taskList'))}
        {button('增加缩进', () => editor.chain().focus().sinkListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem').run(), undefined, undefined, !editor.can().sinkListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem'))}
        {button('减少缩进', () => editor.chain().focus().liftListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem').run(), undefined, undefined, !editor.can().liftListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem'))}
      </Menu>
      <Menu label="插入">
        {button('Draw.io 图表', () => editor.chain().focus().insertContent({ type: 'diagram' }).run())}
        {button('双列排版', () => editor.chain().focus().setColumns(2).run(), undefined, undefined, !editor.can().setColumns(2))}
        {button('三列排版', () => editor.chain().focus().setColumns(3).run(), undefined, undefined, !editor.can().setColumns(3))}
        {button('插入折叠块', () => editor.chain().focus().setDetails().run(), undefined, undefined, !editor.can().setDetails())}
        {button('插入表格', () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), undefined, undefined, !editor.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true }))}
        {button('插入图片', () => { editor.commands.focus(); requestAsset('image'); })}
        {button('插入附件', () => { editor.commands.focus(); requestAsset('attachment'); })}
        {button('插入代码块', () => editor.chain().focus().setCodeBlock().run(), undefined, undefined, !editor.can().setCodeBlock())}
        {button('插入 Mermaid', () => editor.chain().focus().setCodeBlock({ language: 'mermaid' }).run(), undefined, undefined, !editor.can().setCodeBlock({ language: 'mermaid' }))}
        {button('插入提示块', () => editor.chain().focus().wrapIn('callout', { kind: 'note' }).run(), undefined, undefined, !editor.can().wrapIn('callout', { kind: 'note' }))}
        {button('插入分隔线', () => editor.chain().focus().setHorizontalRule().run(), undefined, undefined, !editor.can().setHorizontalRule())}
      </Menu>
      {button('查找替换', () => setFindOpen(value => !value), <MagnifyingGlass size={18} />, findOpen)}
      {editor.isActive('table') ? <Menu label="表格操作">
        {button('合并单元格', () => editor.chain().focus().mergeCells().run(), undefined, undefined, !editor.can().mergeCells())}
        {button('拆分单元格', () => editor.chain().focus().splitCell().run(), undefined, undefined, !editor.can().splitCell())}
        {button('上方插入行', () => editor.chain().focus().addRowBefore().run(), undefined, undefined, !editor.can().addRowBefore())}
        {button('下方插入行', () => editor.chain().focus().addRowAfter().run(), undefined, undefined, !editor.can().addRowAfter())}
        {button('左侧插入列', () => editor.chain().focus().addColumnBefore().run(), undefined, undefined, !editor.can().addColumnBefore())}
        {button('右侧插入列', () => editor.chain().focus().addColumnAfter().run(), undefined, undefined, !editor.can().addColumnAfter())}
      </Menu> : null}
      {editor.isActive('details') ? <Menu label="折叠块操作">
        {button('取消折叠，保留内容', () => editor.chain().focus().unsetDetails().run(), undefined, undefined, !editor.can().unsetDetails())}
      </Menu> : null}
      <Menu label="更多">
        {mark('行内代码', 'code', <><Code size={18} />行内代码</>)}
        {mark('删除线', 'strike', <><TextStrikethrough size={18} />删除线</>)}
        {button('清除文字格式', () => editor.chain().focus().unsetAllMarks().run(), <><Eraser size={18} />清除文字格式</>)}
        <p className="format-shortcuts">⌘ / Ctrl + B 加粗<br />⌘ / Ctrl + I 斜体<br />⌘ / Ctrl + U 下划线<br />⌘ / Ctrl + Z 撤销<br />⌘ / Ctrl + A 逐级全选：当前块 → 父块 → 正文<br />输入 / 插入内容</p>
        {button('收起编辑工具栏', () => setCollapsed(true), <><CaretUp size={18} />收起工具栏</>)}
      </Menu>
    </>}
  </div>;
  const controls = <>{toolbar}{findOpen ? <FindReplacePanel editor={editor} isComposing={isComposing} onClose={() => setFindOpen(false)} /> : null}</>;
  return host ? createPortal(controls, host) : controls;
}
