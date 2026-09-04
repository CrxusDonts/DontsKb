import {
  createEditorExtensions,
  parseEditorDocument,
  repairMissingBlockIds,
  type EditorDocument,
} from '@dontskb/editor';
import { EditorContent, type Editor, useEditor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { BlockControls } from './block-controls';
import { SelectionToolbar } from './selection-toolbar';
import { filterSlashItems, type SlashItem, type SlashItemId } from './slash-items';
import { SlashMenu } from './slash-menu';

interface DocumentEditorProps {
  content: EditorDocument;
  onChange: (document: EditorDocument) => void;
  editable?: boolean;
  onCompositionChange?: (isComposing: boolean) => void;
}

interface SlashSession {
  from: number;
  query: string;
}

function currentTextBlockId(editor: Editor): string | undefined {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.isTextblock && typeof node.attrs.blockId === 'string') {
      return node.attrs.blockId;
    }
  }
  return undefined;
}

function runSlashCommand(editor: Editor, itemId: SlashItemId, session: SlashSession): void {
  const blockId = currentTextBlockId(editor);
  const chain = editor.chain().focus().deleteRange({ from: session.from, to: editor.state.selection.from });
  const idAttributes = blockId === undefined ? {} : { blockId };

  switch (itemId) {
    case 'paragraph':
      chain.setNode('paragraph', idAttributes).run();
      break;
    case 'heading-1':
    case 'heading-2':
    case 'heading-3':
      chain.setNode('heading', { level: Number(itemId.at(-1)), ...idAttributes }).run();
      break;
    case 'bullet-list':
      chain.toggleBulletList().run();
      break;
    case 'ordered-list':
      chain.toggleOrderedList().run();
      break;
    case 'task-list':
      chain.toggleTaskList().run();
      break;
    case 'quote':
      chain.toggleBlockquote().run();
      break;
    case 'code-block':
      chain.setNode('codeBlock', idAttributes).run();
      break;
    case 'divider': {
      chain.run();
      const { $from } = editor.state.selection;
      const depth = $from.depth;
      const node = $from.node(depth);
      const pos = $from.before(depth);
      const divider = editor.schema.nodes.horizontalRule?.create(idAttributes);
      if (divider !== undefined && node.isTextblock) {
        editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, divider));
      }
      break;
    }
  }
}

function slashMenuPosition(editor: Editor, session: SlashSession): { left: number; top: number } {
  try {
    const caret = editor.view.coordsAtPos(session.from);
    const editorBounds = editor.view.dom.getBoundingClientRect();
    return {
      left: Math.max(0, caret.left - editorBounds.left),
      top: Math.max(36, caret.bottom - editorBounds.top + 8),
    };
  } catch {
    return { left: 0, top: 36 };
  }
}

export function DocumentEditor({
  content,
  onChange,
  editable = true,
  onCompositionChange,
}: DocumentEditorProps) {
  const [initialContent] = useState(() => repairMissingBlockIds(content));
  const [slashSession, setSlashSession] = useState<SlashSession | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const slashSessionRef = useRef<SlashSession | null>(null);
  const selectedIndexRef = useRef(0);
  const editorRef = useRef<Editor | null>(null);
  const composingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onCompositionChangeRef = useRef(onCompositionChange);
  onChangeRef.current = onChange;
  onCompositionChangeRef.current = onCompositionChange;

  const updateSlashSession = (session: SlashSession | null) => {
    slashSessionRef.current = session;
    setSlashSession(session);
  };

  const updateSelectedIndex = (index: number) => {
    selectedIndexRef.current = index;
    setSelectedIndex(index);
  };

  const editor = useEditor({
    immediatelyRender: true,
    extensions: createEditorExtensions(),
    content: initialContent,
    editable,
    editorProps: {
      attributes: {
        class: 'document-editor-content',
        role: 'textbox',
        'aria-label': 'Document editor',
        'aria-multiline': 'true',
        spellcheck: 'true',
      },
      handleKeyDown: (_view, event) => {
        const currentEditor = editorRef.current;
        if (currentEditor === null || event.isComposing || composingRef.current) {
          return false;
        }

        const currentSession = slashSessionRef.current;
        if (currentSession === null) {
          if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) {
            return false;
          }
          event.preventDefault();
          const from = currentEditor.state.selection.from;
          currentEditor.commands.insertContent('/');
          updateSelectedIndex(0);
          updateSlashSession({ from, query: '' });
          return true;
        }

        const items = filterSlashItems(currentSession.query);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (items.length > 0) {
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            updateSelectedIndex((selectedIndexRef.current + direction + items.length) % items.length);
          }
          return true;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          const item = items[selectedIndexRef.current];
          if (item !== undefined) {
            runSlashCommand(currentEditor, item.id, currentSession);
            updateSlashSession(null);
            updateSelectedIndex(0);
          }
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          updateSlashSession(null);
          updateSelectedIndex(0);
          return true;
        }
        if (event.key === 'Backspace') {
          event.preventDefault();
          const cursor = currentEditor.state.selection.from;
          if (cursor > currentSession.from) {
            currentEditor.commands.deleteRange({ from: cursor - 1, to: cursor });
          }
          if (currentSession.query.length === 0) {
            updateSlashSession(null);
          } else {
            const nextSession = { ...currentSession, query: currentSession.query.slice(0, -1) };
            updateSlashSession(nextSession);
            updateSelectedIndex(0);
          }
          return true;
        }
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          currentEditor.commands.insertContent(event.key);
          updateSlashSession({ ...currentSession, query: currentSession.query + event.key });
          updateSelectedIndex(0);
          return true;
        }
        return false;
      },
      handleDOMEvents: {
        compositionstart: () => {
          composingRef.current = true;
          onCompositionChangeRef.current?.(true);
          return false;
        },
        compositionend: () => {
          composingRef.current = false;
          onCompositionChangeRef.current?.(false);
          return false;
        },
        blur: () => {
          updateSlashSession(null);
          return false;
        },
      },
    },
    onCreate: ({ editor: createdEditor }) => {
      editorRef.current = createdEditor;
    },
    onUpdate: ({ editor: updatedEditor }) => {
      onChangeRef.current(parseEditorDocument(updatedEditor.getJSON()));
    },
  });
  editorRef.current = editor;

  useEffect(() => {
    editor.setEditable(editable, false);
  }, [editable, editor]);

  useEffect(() => {
    const repairedContent = repairMissingBlockIds(content);
    if (JSON.stringify(editor.getJSON()) !== JSON.stringify(repairedContent)) {
      editor.commands.setContent(repairedContent, { emitUpdate: false });
    }
  }, [content, editor]);

  const filteredItems = useMemo(
    () => filterSlashItems(slashSession?.query ?? ''),
    [slashSession?.query],
  );
  const safeSelectedIndex = filteredItems.length === 0
    ? 0
    : Math.min(selectedIndex, filteredItems.length - 1);

  useEffect(() => {
    const editorElement = editor.view.dom;
    const selectedItem = slashSession === null ? undefined : filteredItems[safeSelectedIndex];
    if (slashSession === null) {
      editorElement.removeAttribute('aria-controls');
      editorElement.removeAttribute('aria-activedescendant');
      return;
    }

    editorElement.setAttribute('aria-controls', 'slash-menu');
    if (selectedItem === undefined) {
      editorElement.removeAttribute('aria-activedescendant');
    } else {
      editorElement.setAttribute('aria-activedescendant', `slash-item-${selectedItem.id}`);
    }

    return () => {
      editorElement.removeAttribute('aria-controls');
      editorElement.removeAttribute('aria-activedescendant');
    };
  }, [editor, filteredItems, safeSelectedIndex, slashSession]);

  const selectSlashItem = (item: SlashItem) => {
    const session = slashSessionRef.current;
    if (session === null || composingRef.current) {
      return;
    }
    runSlashCommand(editor, item.id, session);
    updateSlashSession(null);
    updateSelectedIndex(0);
  };

  return (
    <div className="document-editor" data-editable={editable}>
      <EditorContent editor={editor} />
      <SelectionToolbar editor={editor} isComposing={() => composingRef.current} />
      {editable ? <BlockControls editor={editor} isComposing={() => composingRef.current} /> : null}
      {slashSession === null ? null : (
        <SlashMenu
          items={filteredItems}
          selectedIndex={safeSelectedIndex}
          position={slashMenuPosition(editor, slashSession)}
          onSelect={selectSlashItem}
        />
      )}
    </div>
  );
}
