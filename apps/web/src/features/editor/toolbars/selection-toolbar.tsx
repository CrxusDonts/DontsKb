import { EDITOR_COLORS } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { type Editor, isTextSelection, useEditorState } from '@tiptap/react';
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus';
import { Bold, ChevronDown, Code, Italic, Link, Quote, Sparkles, Strikethrough, Underline } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { AskAgentContext } from '../selection/ask-agent-context';
import { InlineAiPopover } from './inline-ai-popover';
import { LinkPopover } from './link-popover';
import { SelectionToolbarMore } from './selection-toolbar-more';
import { restoreEditorFocusOnClose } from './restore-editor-focus';

interface SelectionToolbarProps {
  editor: Editor;
  isComposing: () => boolean;
  documentId?: string | undefined;
}
export const selectionButtonClass =
  'h-7 min-w-7 shrink-0 rounded-kb-menu-item px-1.5 text-[12.5px] text-kb-float-fg/80 hover:bg-kb-float-fg/12 hover:text-kb-float-fg aria-pressed:bg-kb-float-fg/20 aria-pressed:text-kb-float-fg';
const toolbarDividerClass = 'mx-0.5 h-3.5 w-px shrink-0 bg-kb-float-fg/18';
const paragraphTypes = [
  ['正文', 'paragraph'],
  ['一级标题', 'heading', 1],
  ['二级标题', 'heading', 2],
  ['三级标题', 'heading', 3],
  ['无序列表', 'bulletList'],
  ['有序列表', 'orderedList'],
  ['待办列表', 'taskList'],
  ['引用', 'blockquote'],
  ['代码块', 'codeBlock'],
] as const;
const selectionToolbarPluginKey = 'selectionToolbar';
const compactToolbarWidth = 26 * 16;
type BubbleMenuOptions = NonNullable<BubbleMenuProps['options']>;
export function selectionToolbarOptions(boundary: HTMLElement | null, coarsePointer: boolean): BubbleMenuOptions {
  const topbarHeight =
    boundary?.querySelector<HTMLElement>('[data-shell-top-bar]')?.getBoundingClientRect().height ?? 0;
  const padding = { top: Math.ceil(topbarHeight) + 8, right: 8, bottom: 8, left: 8 };
  const boundaryOption = boundary === null ? {} : { boundary };
  return {
    strategy: 'fixed',
    placement: coarsePointer ? 'bottom-start' : 'top',
    offset: coarsePointer ? 20 : 8,
    flip: { ...boundaryOption, padding, fallbackAxisSideDirection: 'start' },
    shift: { ...boundaryOption, padding },
    size: {
      ...boundaryOption,
      padding,
      apply: ({ availableWidth, elements }) => {
        if (availableWidth <= 0) {
          elements.floating.style.removeProperty('--selection-toolbar-available-width');
          elements.floating.removeAttribute('data-compact');
          return;
        }
        const constrainedWidth = Math.max(0, Math.floor(availableWidth));
        elements.floating.style.setProperty('--selection-toolbar-available-width', `${constrainedWidth}px`);
        elements.floating.toggleAttribute('data-compact', constrainedWidth <= compactToolbarWidth);
      },
    },
    scrollTarget: window,
  };
}
export function SelectionToolbar({ editor, isComposing }: SelectionToolbarProps) {
  const agent = useContext(AskAgentContext);
  const [quoteNotice, setQuoteNotice] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const composingRef = useRef(false);
  const externalComposingRef = useRef(isComposing);
  externalComposingRef.current = isComposing;
  const dismissedSelectionRef = useRef('');
  const anySubmenuOpenRef = useRef(false);
  anySubmenuOpenRef.current = menuOpen || moreOpen || linkOpen || colorOpen || aiOpen;
  const workspaceMain = editor.view.dom.closest<HTMLElement>('.workspace-main');
  const coarsePointer = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const textColorAttr = current.getAttributes('textColor').color;
      const highlightAttr = current.getAttributes('highlight').color;
      return {
        editable: current.isEditable,
        bold: current.isActive('bold'),
        italic: current.isActive('italic'),
        underline: current.isActive('underline'),
        strike: current.isActive('strike'),
        code: current.isActive('code'),
        highlight: current.isActive('highlight'),
        highlightColor: typeof highlightAttr === 'string' ? highlightAttr : null,
        textColor: typeof textColorAttr === 'string' ? textColorAttr : null,
        link: current.isActive('link'),
        quote: current.isActive('blockquote'),
        paragraph:
          [...paragraphTypes]
            .reverse()
            .find(([, type, level]) => current.isActive(type, level ? { level } : {}))?.[0] ?? '正文',
        from: current.state.selection.from,
        to: current.state.selection.to,
      };
    },
  });
  const selectionKey = `${state.from}:${state.to}`;
  useEffect(() => {
    dismissedSelectionRef.current = '';
  }, [selectionKey]);
  useEffect(() => {
    if (!quoteNotice) return;
    const timer = setTimeout(() => setQuoteNotice(''), 2500);
    return () => clearTimeout(timer);
  }, [quoteNotice]);
  const run = (command: () => unknown) => {
    if (editor.isEditable && !editor.isDestroyed && !isComposing()) command();
  };
  useEffect(() => {
    const start = () => {
      composingRef.current = true;
      setLinkOpen(false);
      setColorOpen(false);
      setMenuOpen(false);
      setMoreOpen(false);
      setAiOpen(false);
      if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(selectionToolbarPluginKey, 'hide'));
      }
    };
    const end = () => {
      composingRef.current = false;
      if (editor.isDestroyed || externalComposingRef.current()) return;
      const { selection, doc } = editor.state;
      const { from, to } = selection;
      if (
        isTextSelection(selection) &&
        from < to &&
        doc.textBetween(from, to).trim().length > 0 &&
        dismissedSelectionRef.current !== `${from}:${to}` &&
        (editor.view.hasFocus() || !editor.isEditable)
      ) {
        editor.view.dispatch(editor.state.tr.setMeta(selectionToolbarPluginKey, 'show'));
      }
    };
    const dom = editor.view.dom;
    dom.addEventListener('compositionstart', start);
    dom.addEventListener('compositionend', end);
    return () => {
      dom.removeEventListener('compositionstart', start);
      dom.removeEventListener('compositionend', end);
    };
  }, [editor]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || isComposing()) {
        if (event.key === 'Escape' && editor.view.hasFocus()) event.stopPropagation();
        return;
      }
      if (event.key === 'Escape' && editor.view.hasFocus() && state.from < state.to) {
        event.preventDefault();
        event.stopPropagation();
        dismissedSelectionRef.current = selectionKey;
        setLinkOpen(false);
        setColorOpen(false);
        setMenuOpen(false);
        setMoreOpen(false);
        setAiOpen(false);
        if (!editor.isDestroyed) {
          editor.view.dispatch(editor.state.tr.setMeta(selectionToolbarPluginKey, 'hide'));
        }
        editor.view.focus();
      }
    };
    document.addEventListener('keydown', keydown, true);
    return () => document.removeEventListener('keydown', keydown, true);
  }, [editor, isComposing, selectionKey, state.from, state.to]);
  useEffect(() => {
    if (workspaceMain === null || globalThis.ResizeObserver === undefined) return;
    let frame = 0;
    const updatePosition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!editor.isDestroyed)
          editor.view.dispatch(editor.state.tr.setMeta(selectionToolbarPluginKey, 'updatePosition'));
      });
    };
    const observer = new ResizeObserver(updatePosition);
    observer.observe(workspaceMain);
    const topbar = workspaceMain.querySelector<HTMLElement>('[data-shell-top-bar]');
    if (topbar) observer.observe(topbar);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [editor, workspaceMain]);
  const button = (label: string, icon: React.ReactNode, active: boolean, command: () => unknown, shortcut?: string) => (
    <Tooltip content={label} {...(shortcut ? { shortcut } : {})}>
      <Button
        variant="ghost"
        size="sm"
        className={selectionButtonClass}
        aria-label={label}
        aria-pressed={active}
        onPointerDown={event => event.preventDefault()}
        onClick={() => run(command)}
      >
        {icon}
      </Button>
    </Tooltip>
  );
  const hasColorStyle = state.textColor !== null || state.highlight;
  return (
    <TooltipProvider>
      <BubbleMenu
        editor={editor}
        pluginKey={selectionToolbarPluginKey}
        {...(workspaceMain === null ? {} : { appendTo: workspaceMain })}
        className="selection-toolbar fixed! z-[26] flex w-max max-w-[min(var(--selection-toolbar-available-width,calc(100vw-1rem)),calc(100vw-1rem))] items-center gap-0.5 rounded-kb-control border border-kb-line-strong/35 bg-kb-float-bg p-1 font-kb-ui text-kb-float-fg shadow-kb-overlay kb-content-enter transition-none max-sm:max-w-[calc(100vw-1rem)] max-sm:flex-nowrap max-sm:justify-start max-sm:overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:justify-center"
        role="toolbar"
        aria-label={editor.isEditable ? '文字格式' : '引用选区'}
        updateDelay={120}
        resizeDelay={100}
        shouldShow={({ element, from, state: current, to, view }) =>
          isTextSelection(current.selection) &&
          from < to &&
          current.doc.textBetween(from, to).trim().length > 0 &&
          dismissedSelectionRef.current !== `${from}:${to}` &&
          !composingRef.current &&
          !isComposing() &&
          (view.hasFocus() ||
            element.contains(document.activeElement) ||
            anySubmenuOpenRef.current ||
            (!editor.isEditable && view.dom.contains(window.getSelection()?.anchorNode ?? null)))
        }
        options={selectionToolbarOptions(workspaceMain, coarsePointer)}
      >
        {editor.isEditable ? (
          <>
            <DropdownMenu
              modal={false}
              onOpenChange={open => {
                if (!open || !isComposing()) setMenuOpen(open);
              }}
              open={menuOpen}
            >
              <Tooltip content="段落类型">
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className={selectionButtonClass} aria-label="段落类型">
                    {state.paragraph}
                    <ChevronDown aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
              </Tooltip>
              <DropdownMenuContent
                aria-label="段落类型"
                collisionPadding={8}
                onCloseAutoFocus={event => restoreEditorFocusOnClose(event, editor, isComposing)}
                onKeyDownCapture={event => {
                  if (isImeComposing(event) || isComposing()) event.stopPropagation();
                }}
              >
                {paragraphTypes.map(([label, type, level]) => (
                  <DropdownMenuItem
                    key={label}
                    className={state.paragraph === label ? 'bg-kb-tint text-kb-tint-fg' : undefined}
                    onSelect={() =>
                      run(() => {
                        return type === 'codeBlock'
                          ? editor.chain().focus().setCodeBlock().run()
                          : editor.chain().focus().convertSelectedBlocks(type, level).run();
                      })
                    }
                  >
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <span role="separator" className={toolbarDividerClass} />
            {button('加粗', <Bold aria-hidden />, state.bold, () => editor.chain().focus().toggleBold().run(), '⌘B')}
            {button(
              '斜体',
              <Italic aria-hidden />,
              state.italic,
              () => editor.chain().focus().toggleItalic().run(),
              '⌘I',
            )}
            {button(
              '下划线',
              <Underline aria-hidden />,
              state.underline,
              () => editor.chain().focus().toggleUnderline().run(),
              '⌘U',
            )}
            {button(
              '删除线',
              <Strikethrough aria-hidden />,
              state.strike,
              () => editor.chain().focus().toggleStrike().run(),
              '⌘⇧X',
            )}
            {button(
              '行内代码',
              <Code aria-hidden />,
              state.code,
              () => editor.chain().focus().toggleCode().run(),
              '⌘E',
            )}
            <span role="separator" className={toolbarDividerClass} />
            <Popover
              open={colorOpen}
              onOpenChange={open => {
                if (!open || !isComposing()) setColorOpen(open);
              }}
            >
              <Tooltip content="文字色与高亮">
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={selectionButtonClass}
                    aria-label="文字色与高亮"
                    aria-pressed={hasColorStyle}
                    onPointerDown={event => event.preventDefault()}
                  >
                    <span
                      aria-hidden
                      className="inline-flex size-4 items-center justify-center rounded-[4px] text-[12px] font-semibold leading-none"
                      style={{
                        color: state.textColor ?? undefined,
                        backgroundColor:
                          state.highlightColor ?? (state.highlight ? 'var(--kb-warning-tint)' : undefined),
                      }}
                    >
                      A
                    </span>
                    <ChevronDown aria-hidden className="size-3 opacity-70" />
                  </Button>
                </PopoverTrigger>
              </Tooltip>
              <PopoverContent
                aria-label="文字色与高亮"
                className="w-auto min-w-[214px] p-2.5"
                collisionPadding={8}
                onOpenAutoFocus={event => event.preventDefault()}
                onFocusOutside={event => {
                  if (editor.view.dom.contains(event.target as Node | null)) event.preventDefault();
                }}
                onCloseAutoFocus={event => restoreEditorFocusOnClose(event, editor, isComposing)}
                onKeyDownCapture={event => {
                  if (isImeComposing(event) || isComposing()) event.stopPropagation();
                }}
              >
                <div className="grid gap-2.5">
                  <div>
                    <div className="mb-1.5 text-[11px] font-medium text-kb-fg-muted">文字颜色</div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="默认文字色"
                        aria-pressed={state.textColor === null}
                        title="默认文字色"
                        className={`grid size-6 cursor-pointer place-items-center rounded-full border text-[11px] font-semibold text-kb-fg transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                          state.textColor === null
                            ? 'border-kb-primary ring-2 ring-kb-ring'
                            : 'border-kb-control bg-kb-surface'
                        }`}
                        onMouseDown={event => event.preventDefault()}
                        onPointerDown={event => event.preventDefault()}
                        onClick={() => run(() => editor.chain().focus().unsetMark('textColor').run())}
                      >
                        A
                      </button>
                      {EDITOR_COLORS.map(color => {
                        const active = state.textColor === color.text;
                        return (
                          <button
                            key={color.name}
                            type="button"
                            aria-label={`文字色：${color.name}`}
                            aria-pressed={active}
                            title={`文字色：${color.name}`}
                            className={`grid size-6 cursor-pointer place-items-center rounded-full border text-[11px] font-semibold transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                              active ? 'border-kb-primary ring-2 ring-kb-ring' : 'border-kb-line bg-kb-surface'
                            }`}
                            style={{ color: color.text }}
                            onMouseDown={event => event.preventDefault()}
                            onPointerDown={event => event.preventDefault()}
                            onClick={() =>
                              run(() =>
                                active
                                  ? editor.chain().focus().unsetMark('textColor').run()
                                  : editor.chain().focus().setMark('textColor', { color: color.text }).run(),
                              )
                            }
                          >
                            A
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-kb-fg-muted">背景高亮</span>
                      <button
                        type="button"
                        aria-label="高亮"
                        aria-pressed={state.highlight && state.highlightColor === null}
                        className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-kb-fg-muted transition-colors hover:bg-kb-subtle hover:text-kb-fg aria-pressed:bg-kb-tint aria-pressed:text-kb-tint-fg"
                        onMouseDown={event => event.preventDefault()}
                        onPointerDown={event => event.preventDefault()}
                        onClick={() => run(() => editor.chain().focus().toggleHighlight().run())}
                      >
                        默认高亮
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="无背景高亮"
                        aria-pressed={!state.highlight}
                        title="无背景高亮"
                        className={`relative grid size-6 cursor-pointer place-items-center rounded-full border text-[10px] text-kb-fg-muted transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                          !state.highlight ? 'border-kb-primary ring-2 ring-kb-ring' : 'border-kb-control bg-kb-surface'
                        }`}
                        onMouseDown={event => event.preventDefault()}
                        onPointerDown={event => event.preventDefault()}
                        onClick={() => run(() => editor.chain().focus().unsetHighlight().run())}
                      >
                        <span aria-hidden className="h-px w-3.5 -rotate-45 bg-kb-fg-faint" />
                      </button>
                      {EDITOR_COLORS.map(color => {
                        const active = state.highlightColor === color.background;
                        return (
                          <button
                            key={color.name}
                            type="button"
                            aria-label={`高亮：${color.name}`}
                            aria-pressed={active}
                            title={`高亮：${color.name}`}
                            className={`size-6 cursor-pointer rounded-full border transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                              active ? 'border-kb-primary ring-2 ring-kb-ring' : 'border-black/10 dark:border-white/15'
                            }`}
                            style={{ backgroundColor: color.background }}
                            onMouseDown={event => event.preventDefault()}
                            onPointerDown={event => event.preventDefault()}
                            onClick={() =>
                              run(() =>
                                active
                                  ? editor.chain().focus().unsetHighlight().run()
                                  : editor.chain().focus().setHighlight({ color: color.background }).run(),
                              )
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
            <LinkPopover
              editor={editor}
              open={linkOpen}
              onOpenChange={open => {
                if (!open || !isComposing()) setLinkOpen(open);
              }}
              isComposing={isComposing}
            >
              <Button
                variant="ghost"
                size="sm"
                className={selectionButtonClass}
                aria-label={state.link ? '编辑链接' : '添加链接'}
                aria-pressed={state.link}
              >
                <Link aria-hidden />
              </Button>
            </LinkPopover>
            {button('引用', <Quote aria-hidden />, state.quote, () => editor.chain().focus().toggleBlockquote().run())}
            <SelectionToolbarMore editor={editor} isComposing={isComposing} onOpenChange={setMoreOpen} />
            {agent ? (
              <>
                <span role="separator" className={toolbarDividerClass} />
                <InlineAiPopover
                  editor={editor}
                  open={aiOpen}
                  onOpenChange={open => {
                    if (!open || !isComposing()) setAiOpen(open);
                  }}
                  isComposing={isComposing}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`${selectionButtonClass} bg-kb-accent/25 text-kb-float-fg hover:bg-kb-accent/40 hover:text-kb-float-fg`}
                    aria-label="问 Agent"
                    aria-expanded={aiOpen}
                    onPointerDown={event => event.preventDefault()}
                  >
                    <Sparkles aria-hidden />
                  </Button>
                </InlineAiPopover>
              </>
            ) : null}
          </>
        ) : (
          <Tooltip content="引用选区">
            <Button
              size="sm"
              variant="ghost"
              className={selectionButtonClass}
              aria-label="引用选区"
              onPointerDown={event => event.preventDefault()}
              onClick={async () => {
                if (isComposing()) return;
                try {
                  await navigator.clipboard.writeText(
                    editor.state.doc
                      .textBetween(state.from, state.to, '\n')
                      .split('\n')
                      .map(line => `> ${line}`)
                      .join('\n'),
                  );
                  setQuoteNotice('已复制引用');
                } catch {
                  setQuoteNotice('无法复制引用，请检查剪贴板权限');
                }
              }}
            >
              <Quote aria-hidden />
              引用选区
            </Button>
          </Tooltip>
        )}
        {quoteNotice ? (
          <span role="status" className="max-w-full px-1.5 text-xs text-kb-float-fg/80">
            {quoteNotice}
          </span>
        ) : null}
      </BubbleMenu>
    </TooltipProvider>
  );
}
