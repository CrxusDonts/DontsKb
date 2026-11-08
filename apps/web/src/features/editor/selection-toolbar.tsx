import {
  CodeIcon,
  EraserIcon,
  HighlighterIcon,
  LinkSimpleIcon,
  TextBIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
} from '@phosphor-icons/react';
import { type Editor, isTextSelection, useEditorState } from '@tiptap/react';
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus';
import { useEffect, useState } from 'react';
import { Button } from '../../ui/button';
import { ToolbarButton as UiToolbarButton } from '../../ui/toolbar-button';
import { LinkPopover } from './link-popover';

interface SelectionToolbarProps {
  editor: Editor;
  isComposing: () => boolean;
  documentId?: string | undefined;
}
interface ToolbarButtonProps {
  label: string;
  active: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}
const selectionToolbarPluginKey = 'selectionToolbar';
const compactToolbarWidth = 26 * 16;
type BubbleMenuOptions = NonNullable<BubbleMenuProps['options']>;
export function selectionToolbarOptions(boundary: HTMLElement | null, coarsePointer: boolean): BubbleMenuOptions {
  const topbarHeight = boundary?.querySelector<HTMLElement>('.workspace-topbar')?.getBoundingClientRect().height ?? 0;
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
function ToolbarButton({ label, active, onSelect, children }: ToolbarButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="editor-toolbar-button size-8 rounded-md aria-pressed:bg-selected aria-pressed:text-accent"
      type="button"
      aria-label={label}
      aria-pressed={active}
      onPointerDown={event => event.preventDefault()}
      onClick={onSelect}
    >
      {children}
    </Button>
  );
}
export function SelectionToolbar({ editor, isComposing, documentId }: SelectionToolbarProps) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [dismissedSelection, setDismissedSelection] = useState('');
  const workspaceMain = editor.view.dom.closest<HTMLElement>('.workspace-main');
  const coarsePointer = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
  const active = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      bold: currentEditor.isActive('bold'),
      italic: currentEditor.isActive('italic'),
      underline: currentEditor.isActive('underline'),
      strike: currentEditor.isActive('strike'),
      code: currentEditor.isActive('code'),
      highlight: currentEditor.isActive('highlight'),
      link: currentEditor.isActive('link'),
      from: currentEditor.state.selection.from,
      to: currentEditor.state.selection.to,
    }),
  });
  const canFormat = () => editor.isEditable && !isComposing();
  const selectionKey = `${active.from}:${active.to}`;
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && active.from < active.to) {
        event.preventDefault();
        setDismissedSelection(selectionKey);
        setLinkOpen(false);
        return;
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [active.from, active.to, documentId, selectionKey]);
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
    const topbar = workspaceMain.querySelector<HTMLElement>('.workspace-topbar');
    if (topbar) observer.observe(topbar);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [editor, workspaceMain]);
  const runFormatCommand = (command: () => void) => {
    if (canFormat()) {
      command();
    }
  };
  if (dismissedSelection === selectionKey) return null;
  return (
    <BubbleMenu
      editor={editor}
      pluginKey={selectionToolbarPluginKey}
      {...(workspaceMain === null ? {} : { appendTo: workspaceMain })}
      className="selection-toolbar"
      aria-label={editor.isEditable ? '文字格式' : '引用选区'}
      updateDelay={120}
      resizeDelay={100}
      shouldShow={({ editor: currentEditor, element, from, state, to, view }) =>
        currentEditor.isEditable &&
        isTextSelection(state.selection) &&
        from < to &&
        dismissedSelection !== `${from}:${to}` &&
        (view.hasFocus() || element.contains(document.activeElement)) &&
        !isComposing()
      }
      options={selectionToolbarOptions(workspaceMain, coarsePointer)}
    >
      {editor.isEditable ? (
        <ToolbarButton
          label="加粗"
          active={active.bold}
          onSelect={() => runFormatCommand(() => editor.chain().focus().toggleBold().run())}
        >
          <TextBIcon aria-hidden size={17} weight="bold" />
        </ToolbarButton>
      ) : null}
      {editor.isEditable ? (
        <>
          <ToolbarButton
            label="斜体"
            active={active.italic}
            onSelect={() => runFormatCommand(() => editor.chain().focus().toggleItalic().run())}
          >
            <TextItalicIcon aria-hidden size={17} />
          </ToolbarButton>
          <ToolbarButton
            label="下划线"
            active={active.underline}
            onSelect={() => runFormatCommand(() => editor.chain().focus().toggleUnderline().run())}
          >
            <TextUnderlineIcon aria-hidden size={17} />
          </ToolbarButton>
          <ToolbarButton
            label="删除线"
            active={active.strike}
            onSelect={() => runFormatCommand(() => editor.chain().focus().toggleStrike().run())}
          >
            <TextStrikethroughIcon aria-hidden size={17} />
          </ToolbarButton>
          <ToolbarButton
            label="行内代码"
            active={active.code}
            onSelect={() => runFormatCommand(() => editor.chain().focus().toggleCode().run())}
          >
            <CodeIcon aria-hidden size={17} />
          </ToolbarButton>
          <ToolbarButton
            label="高亮"
            active={active.highlight}
            onSelect={() => runFormatCommand(() => editor.chain().focus().toggleHighlight().run())}
          >
            <HighlighterIcon aria-hidden size={17} />
          </ToolbarButton>
          <ToolbarButton
            label="清除文字格式"
            active={false}
            onSelect={() => runFormatCommand(() => editor.chain().focus().unsetAllMarks().run())}
          >
            <EraserIcon aria-hidden size={17} />
          </ToolbarButton>
          <div className="selection-toolbar-link">
            <UiToolbarButton
              size="icon"
              className="editor-toolbar-button size-8 rounded-md aria-pressed:bg-selected aria-pressed:text-accent"
              type="button"
              aria-label={active.link ? '编辑链接' : '添加链接'}
              aria-pressed={active.link}
              aria-haspopup="dialog"
              aria-expanded={linkOpen}
              onPointerDown={event => event.preventDefault()}
              onClick={() => {
                if (canFormat()) setLinkOpen(current => !current);
              }}
            >
              <LinkSimpleIcon aria-hidden size={17} />
            </UiToolbarButton>
            <LinkPopover editor={editor} open={linkOpen} onOpenChange={setLinkOpen} />
          </div>
        </>
      ) : null}
    </BubbleMenu>
  );
}
