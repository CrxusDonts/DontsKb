import {
  Code,
  Highlighter,
  LinkSimple,
  TextB,
  TextItalic,
  TextStrikethrough,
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
      onPointerDown={(event) => event.preventDefault()}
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
      aria-label="Text formatting"
      updateDelay={0}
      resizeDelay={0}
      shouldShow={({ editor: currentEditor, element, from, state, to, view }) => (
        currentEditor.isEditable
        && isTextSelection(state.selection)
        && from < to
        && (view.hasFocus() || element.contains(document.activeElement))
        && !isComposing()
      )}
      options={{ placement: 'top', offset: 8 }}
    >
      <ToolbarButton
        label="Bold"
        active={active.bold}
        onSelect={() => runFormatCommand(() => editor.chain().focus().toggleBold().run())}
      >
        <TextB aria-hidden size={17} weight="bold" />
      </ToolbarButton>
      <ToolbarButton
        label="Italic"
        active={active.italic}
        onSelect={() => runFormatCommand(() => editor.chain().focus().toggleItalic().run())}
      >
        <TextItalic aria-hidden size={17} />
      </ToolbarButton>
      <ToolbarButton
        label="Strike"
        active={active.strike}
        onSelect={() => runFormatCommand(() => editor.chain().focus().toggleStrike().run())}
      >
        <TextStrikethrough aria-hidden size={17} />
      </ToolbarButton>
      <ToolbarButton
        label="Inline code"
        active={active.code}
        onSelect={() => runFormatCommand(() => editor.chain().focus().toggleCode().run())}
      >
        <Code aria-hidden size={17} />
      </ToolbarButton>
      <ToolbarButton
        label="Highlight"
        active={active.highlight}
        onSelect={() => runFormatCommand(() => editor.chain().focus().toggleHighlight().run())}
      >
        <Highlighter aria-hidden size={17} />
      </ToolbarButton>
      <div className="selection-toolbar-link">
        <button
          className="editor-toolbar-button"
          type="button"
          aria-label={active.link ? '编辑链接' : '添加链接'}
          aria-pressed={active.link}
          aria-haspopup="dialog"
          aria-expanded={linkOpen}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            if (canFormat()) setLinkOpen((current) => !current);
          }}
        >
          <LinkSimple aria-hidden size={17} />
        </button>
        <LinkPopover editor={editor} open={linkOpen} onOpenChange={setLinkOpen} />
      </div>
    </BubbleMenu>
  );
}
