import {
  CodeIcon,
  HighlighterIcon,
  LinkSimpleIcon,
  TextBIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  EraserIcon,
  TextStrikethroughIcon,
} from '@phosphor-icons/react';
import { isTextSelection, type Editor, useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { useState } from 'react';

import { LinkPopover } from './link-popover';

interface SelectionToolbarProps {
  editor: Editor;
  isComposing: () => boolean;
}

interface ToolbarButtonProps {
  label: string;
  active: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}

function ToolbarButton({ label, active, onSelect, children }: ToolbarButtonProps) {
  return (
    <button
      className="editor-toolbar-button"
      type="button"
      aria-label={label}
      aria-pressed={active}
      onPointerDown={event => event.preventDefault()}
      onClick={onSelect}
    >
      {children}
    </button>
  );
}

export function SelectionToolbar({ editor, isComposing }: SelectionToolbarProps) {
  const [linkOpen, setLinkOpen] = useState(false);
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
    }),
  });

  const canFormat = () => editor.isEditable && !isComposing();

  const runFormatCommand = (command: () => void) => {
    if (canFormat()) {
      command();
    }
  };

  return (
    <BubbleMenu
      editor={editor}
      className="selection-toolbar"
      aria-label="文字格式"
      updateDelay={0}
      resizeDelay={0}
      shouldShow={({ editor: currentEditor, element, from, state, to, view }) =>
        currentEditor.isEditable &&
        isTextSelection(state.selection) &&
        from < to &&
        (view.hasFocus() || element.contains(document.activeElement)) &&
        !isComposing()
      }
      options={{ placement: 'top', offset: 8 }}
    >
      <ToolbarButton
        label="加粗"
        active={active.bold}
        onSelect={() => runFormatCommand(() => editor.chain().focus().toggleBold().run())}
      >
        <TextBIcon aria-hidden size={17} weight="bold" />
      </ToolbarButton>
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
        <button
          className="editor-toolbar-button"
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
        </button>
        <LinkPopover editor={editor} open={linkOpen} onOpenChange={setLinkOpen} />
      </div>
    </BubbleMenu>
  );
}
