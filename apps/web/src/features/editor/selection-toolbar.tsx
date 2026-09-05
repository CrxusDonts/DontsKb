import { Code, LinkSimple, TextB, TextItalic, TextStrikethrough } from '@phosphor-icons/react';
import { isTextSelection, type Editor, useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';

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
  const active = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      bold: currentEditor.isActive('bold'),
      italic: currentEditor.isActive('italic'),
      strike: currentEditor.isActive('strike'),
      code: currentEditor.isActive('code'),
      link: currentEditor.isActive('link'),
    }),
  });

  const canFormat = () => editor.isEditable && !isComposing();

  const runFormatCommand = (command: () => void) => {
    if (canFormat()) {
      command();
    }
  };

  const toggleLink = () => {
    if (!canFormat()) {
      return;
    }
    if (editor.isActive('link')) {
      editor.chain().focus().unsetLink().run();
      return;
    }

    const href = globalThis.prompt?.('Paste or enter a URL');
    if (href?.trim()) {
      editor.chain().focus().setLink({ href: href.trim() }).run();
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
      <ToolbarButton label={active.link ? 'Remove link' : 'Add link'} active={active.link} onSelect={toggleLink}>
        <LinkSimple aria-hidden size={17} />
      </ToolbarButton>
    </BubbleMenu>
  );
}
