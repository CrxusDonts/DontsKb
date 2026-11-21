import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { type Editor, isTextSelection, useEditorState } from '@tiptap/react';
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus';
import { Bold, ChevronDown, Italic, Link, Quote, Sparkles } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { AskAgentContext } from '../selection/ask-agent-context';
import { LinkPopover } from './link-popover';
import { SelectionToolbarMore } from './selection-toolbar-more';

interface SelectionToolbarProps {
  editor: Editor;
  isComposing: () => boolean;
  documentId?: string | undefined;
}
export const selectionButtonClass =
  'h-7 min-w-7 rounded-[7px] px-1.5 text-[12.5px] text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg aria-pressed:bg-kb-tint aria-pressed:text-kb-tint-fg pointer-coarse:min-w-11';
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
  const [composing, setComposing] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [dismissedSelection, setDismissedSelection] = useState('');
  const workspaceMain = editor.view.dom.closest<HTMLElement>('.workspace-main');
  const coarsePointer = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      editable: current.isEditable,
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      link: current.isActive('link'),
      quote: current.isActive('blockquote'),
      paragraph:
        [...paragraphTypes].reverse().find(([, type, level]) => current.isActive(type, level ? { level } : {}))?.[0] ??
        '正文',
      from: current.state.selection.from,
      to: current.state.selection.to,
    }),
  });
  const selectionKey = `${state.from}:${state.to}`;
  useEffect(() => {
    setDismissedSelection('');
  }, [selectionKey]);
  const run = (command: () => unknown) => {
    if (editor.isEditable && !editor.isDestroyed && !isComposing()) command();
  };
  useEffect(() => {
    const start = () => {
      setComposing(true);
      setLinkOpen(false);
      setMenuOpen(false);
      setMoreOpen(false);
    };
    const end = () => setComposing(false);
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
        setDismissedSelection(selectionKey);
        setLinkOpen(false);
        setMenuOpen(false);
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
  if (dismissedSelection === selectionKey || composing || isComposing()) return null;
  return (
    <TooltipProvider>
      <BubbleMenu
        editor={editor}
        pluginKey={selectionToolbarPluginKey}
        {...(workspaceMain === null ? {} : { appendTo: workspaceMain })}
        className="selection-toolbar kb-glass z-[26] flex max-w-[min(var(--selection-toolbar-available-width,calc(100vw-1rem)),calc(100vw-1rem))] flex-wrap items-center justify-center gap-0.5 rounded-xl border border-kb-line p-1 font-kb-ui text-kb-fg shadow-kb-overlay motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]"
        role="toolbar"
        aria-label={editor.isEditable ? '文字格式' : '引用选区'}
        updateDelay={120}
        resizeDelay={100}
        shouldShow={({ element, from, state: current, to, view }) =>
          isTextSelection(current.selection) &&
          from < to &&
          current.doc.textBetween(from, to).trim().length > 0 &&
          dismissedSelection !== `${from}:${to}` &&
          !isComposing() &&
          (view.hasFocus() ||
            element.contains(document.activeElement) ||
            menuOpen ||
            moreOpen ||
            linkOpen ||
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
                onCloseAutoFocus={event => {
                  event.preventDefault();
                  if (!editor.isDestroyed && !isComposing()) editor.view.focus();
                }}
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
            {button('加粗', <Bold aria-hidden />, state.bold, () => editor.chain().focus().toggleBold().run(), '⌘B')}
            {button(
              '斜体',
              <Italic aria-hidden />,
              state.italic,
              () => editor.chain().focus().toggleItalic().run(),
              '⌘I',
            )}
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
                <span role="separator" className="mx-1 h-4 w-px bg-kb-line" />
                <Tooltip content="问 Agent">
                  <Button
                    size="sm"
                    className={`${selectionButtonClass} bg-kb-tint text-kb-tint-fg hover:bg-kb-primary/15 hover:text-kb-tint-fg`}
                    aria-label="问 Agent"
                    onPointerDown={event => event.preventDefault()}
                    onClick={() => {
                      if (!isComposing())
                        agent.askAgent({
                          text: editor.state.doc.textBetween(state.from, state.to, '\n'),
                          from: state.from,
                          to: state.to,
                        });
                    }}
                  >
                    <Sparkles aria-hidden />问 Agent
                  </Button>
                </Tooltip>
              </>
            ) : null}
          </>
        ) : (
          <Tooltip content="引用选区">
            <Button
              size="sm"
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
          <span role="status" className="max-w-full text-xs text-kb-fg-muted">
            {quoteNotice}
          </span>
        ) : null}
      </BubbleMenu>
    </TooltipProvider>
  );
}
