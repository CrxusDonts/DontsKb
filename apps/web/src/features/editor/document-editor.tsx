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
  to: number;
}

const normalizedDocumentCache = new WeakMap<EditorDocument, EditorDocument>();

function normalizeDocument(content: EditorDocument): EditorDocument {
  const cached = normalizedDocumentCache.get(content);
  if (cached !== undefined) {
    return cached;
  }

  const normalized = repairMissingBlockIds(content);
  normalizedDocumentCache.set(content, normalized);
  normalizedDocumentCache.set(normalized, normalized);
  return normalized;
}

function slashTextInRange(editor: Editor, session: SlashSession): string | null {
  const { doc } = editor.state;
  if (
    !editor.isEditable
    || session.from < 0
    || session.to <= session.from
    || session.to > doc.content.size
  ) {
    return null;
  }

  const $from = doc.resolve(session.from);
  const $to = doc.resolve(session.to);
  if (!$from.parent.isTextblock || $from.parent !== $to.parent) {
    return null;
  }
  if (doc.textBetween(session.from, session.from + 1, '', '') !== '/') {
    return null;
  }

  return doc.textBetween(session.from + 1, session.to, '', '');
}

function slashQuery(editor: Editor, session: SlashSession): string | null {
  const { selection } = editor.state;
  if (
    !selection.empty
    || selection.from < session.from + 1
    || selection.from > session.to
  ) {
    return null;
  }
  return slashTextInRange(editor, session);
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

function runSlashCommand(editor: Editor, itemId: SlashItemId, session: SlashSession): boolean {
  if (!editor.isEditable || slashQuery(editor, session) === null) {
    return false;
  }

  const blockId = currentTextBlockId(editor);
  const chain = editor.chain().focus().deleteRange({ from: session.from, to: session.to });
  const idAttributes = blockId === undefined ? {} : { blockId };

  switch (itemId) {
    case 'paragraph':
      return chain.setNode('paragraph', idAttributes).run();
    case 'heading-1':
    case 'heading-2':
    case 'heading-3':
      return chain.setNode('heading', { level: Number(itemId.at(-1)), ...idAttributes }).run();
    case 'bullet-list':
      return chain.toggleBulletList().run();
    case 'ordered-list':
      return chain.toggleOrderedList().run();
    case 'task-list':
      return chain.toggleTaskList().run();
    case 'quote':
      return chain.toggleBlockquote().run();
    case 'code-block':
      return chain.setNode('codeBlock', idAttributes).run();
    case 'divider': {
      if (!chain.run()) {
        return false;
      }
      const { $from } = editor.state.selection;
      const depth = $from.depth;
      const node = $from.node(depth);
      const pos = $from.before(depth);
      const divider = editor.schema.nodes.horizontalRule?.create(idAttributes);
      if (divider !== undefined && node.isTextblock) {
        editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, divider));
        return true;
      }
      return false;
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
  const [initialContent] = useState(() => normalizeDocument(content));
  const [slashSession, setSlashSession] = useState<SlashSession | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const slashSessionRef = useRef<SlashSession | null>(null);
  const selectedIndexRef = useRef(0);
  const editorRef = useRef<Editor | null>(null);
  const composingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onCompositionChangeRef = useRef(onCompositionChange);
  const lastNormalizationNotificationRef = useRef<EditorDocument | null>(null);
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
        if (
          currentEditor === null
          || !currentEditor.isEditable
          || event.isComposing
          || composingRef.current
        ) {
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
          updateSlashSession({ from, to: currentEditor.state.selection.from });
          return true;
        }

        const query = slashQuery(currentEditor, currentSession);
        if (query === null) {
          updateSlashSession(null);
          updateSelectedIndex(0);
          return false;
        }

        const items = filterSlashItems(query);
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
            const result = runSlashCommand(currentEditor, item.id, currentSession);
            if (result) {
              updateSlashSession(null);
              updateSelectedIndex(0);
            }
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
          updateSelectedIndex(0);
          return true;
        }
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          currentEditor.commands.insertContent(event.key);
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
          const currentEditor = editorRef.current;
          const currentSession = slashSessionRef.current;
          if (
            currentEditor !== null
            && currentSession !== null
            && slashQuery(currentEditor, currentSession) !== null
          ) {
            updateSlashSession({ ...currentSession });
            updateSelectedIndex(0);
          } else if (currentSession !== null) {
            updateSlashSession(null);
            updateSelectedIndex(0);
          }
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
    onTransaction: ({ editor: updatedEditor, transaction, appendedTransactions }) => {
      const currentSession = slashSessionRef.current;
      if (currentSession === null) {
        return;
      }

      const mappedSession = [transaction, ...appendedTransactions].reduce<SlashSession>(
        (session, currentTransaction) => ({
          from: currentTransaction.mapping.map(session.from, -1),
          to: currentTransaction.mapping.map(session.to, 1),
        }),
        currentSession,
      );
      const nextQuery = composingRef.current
        ? slashTextInRange(updatedEditor, mappedSession)
        : slashQuery(updatedEditor, mappedSession);
      if (nextQuery === null) {
        updateSlashSession(null);
        updateSelectedIndex(0);
        return;
      }

      const documentChanged = transaction.docChanged
        || appendedTransactions.some((appendedTransaction) => appendedTransaction.docChanged);
      if (
        documentChanged
        || mappedSession.from !== currentSession.from
        || mappedSession.to !== currentSession.to
      ) {
        updateSlashSession(mappedSession);
        updateSelectedIndex(0);
      }
    },
  });
  editorRef.current = editor;

  useEffect(() => {
    editor.setEditable(editable, false);
    if (!editable) {
      updateSlashSession(null);
      updateSelectedIndex(0);
    }
  }, [editable, editor]);

  useEffect(() => {
    const normalizedContent = normalizeDocument(content);
    if (JSON.stringify(editor.getJSON()) !== JSON.stringify(normalizedContent)) {
      updateSlashSession(null);
      updateSelectedIndex(0);
      editor
        .chain()
        .setContent(normalizedContent, { emitUpdate: false })
        .setMeta('addToHistory', false)
        .run();
    }
    if (
      normalizedContent !== content
      && lastNormalizationNotificationRef.current !== normalizedContent
    ) {
      lastNormalizationNotificationRef.current = normalizedContent;
      onChangeRef.current(parseEditorDocument(editor.getJSON()));
    }
  }, [content, editor]);

  const currentSlashQuery = slashSession === null ? null : slashQuery(editor, slashSession);
  const filteredItems = useMemo(
    () => filterSlashItems(currentSlashQuery ?? ''),
    [currentSlashQuery],
  );
  const safeSelectedIndex = filteredItems.length === 0
    ? 0
    : Math.min(selectedIndex, filteredItems.length - 1);
  const slashMenuOpen = editable && slashSession !== null && currentSlashQuery !== null;

  useEffect(() => {
    const editorElement = editor.view.dom;
    const selectedItem = slashMenuOpen ? filteredItems[safeSelectedIndex] : undefined;
    if (!slashMenuOpen) {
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
  }, [editor, filteredItems, safeSelectedIndex, slashMenuOpen]);

  const selectSlashItem = (item: SlashItem) => {
    const session = slashSessionRef.current;
    if (session === null || composingRef.current || !editor.isEditable) {
      return;
    }
    if (runSlashCommand(editor, item.id, session)) {
      updateSlashSession(null);
      updateSelectedIndex(0);
    }
  };

  return (
    <div className="document-editor" data-editable={editable}>
      <EditorContent editor={editor} />
      {editable ? (
        <SelectionToolbar editor={editor} isComposing={() => composingRef.current} />
      ) : null}
      {editable ? <BlockControls editor={editor} isComposing={() => composingRef.current} /> : null}
      {!slashMenuOpen || slashSession === null ? null : (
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
