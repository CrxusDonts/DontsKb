import { createDiagramNodeViewExtension, DiagramServicesProvider } from '../diagrams/diagram-node-view';
import { createColumnsNodeViewExtension } from './columns-node-view';
import { PagePreview } from './page-preview';
import {
  createEditorExtensions,
  parseEditorDocument,
  repairMissingBlockIds,
  type EditorDocument,
} from '@dontskb/editor';
import { Decoration, EditorContent, type Editor, Extension, useEditor } from '@tiptap/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useApiClient } from '../../app/providers';
import { createAssetApi, type AssetApi } from '../assets/asset-api';
import { AssetUploadController, type AssetUploadKind } from '../assets/asset-upload-controller';
import { createAssetNodeViewExtensions } from '../assets/asset-node-view';
import { revealDetails } from './reveal-details';
import { FormatToolbar } from './format-toolbar';
import { BlockControls } from './block-controls';
import { ClipboardExtension } from './clipboard-extension';
import { createCalloutNodeViewExtension } from './callout-node-view';
import { createCodeBlockNodeViewExtension } from './code-block-node-view';
import { createAssetUploadExtension, startAssetUpload } from './asset-upload-extension';
import { filterInternalLinkItems, type InternalLinkItem } from './internal-link-items';
import { InternalLinkMenu } from './internal-link-menu';
import { TableToolbar } from './table-toolbar';
import { SelectionToolbar } from './selection-toolbar';
import { filterSlashItems, type SlashItem, type SlashItemId } from './slash-items';
import { SlashMenu } from './slash-menu';

interface DocumentEditorProps {
  documentId?: string | undefined;
  workspaceId?: string | undefined;
  content: EditorDocument;
  onChange: (document: EditorDocument) => void;
  editable?: boolean;
  ariaLabel?: string;
  onCompositionChange?: (isComposing: boolean) => void;
  internalLinkItems?: readonly InternalLinkItem[];
  onOpenInternalLink?: (documentId: string, blockId?: string) => void;
  targetBlockId?: string | undefined;
  blockNavigationToken?: string | undefined;
  onBlockTargetMissing?: (missing: boolean) => void;
  assetApi?: AssetApi | undefined;
  onPendingUploadsChange?: ((pending: boolean) => void) | undefined;
}

interface SlashSession {
  from: number;
  to: number;
}

interface InternalLinkSession {
  from: number;
  to: number;
}

const emptyInternalLinkItems: readonly InternalLinkItem[] = [];

interface BlockTargetStorage {
  targetBlockId: string | null;
}

const BlockTarget = Extension.create<Record<string, never>, BlockTargetStorage>({
  name: 'blockTarget',

  addStorage() {
    return { targetBlockId: null };
  },

  addDecorations() {
    return {
      update: 'manual',
      create: ({ state }) => {
        const targetBlockId = this.storage.targetBlockId;
        if (targetBlockId === null) {
          return [];
        }
        const decorations: Decoration[] = [];
        state.doc.descendants((node, position) => {
          if (node.attrs.blockId === targetBlockId) {
            decorations.push(Decoration.Node(
              position,
              position + node.nodeSize,
              { class: 'block-target-flash' },
            ));
            return false;
          }
          return true;
        });
        return decorations;
      },
    };
  },
});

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

function internalLinkTextInRange(editor: Editor, session: InternalLinkSession): string | null {
  const { doc } = editor.state;
  if (
    !editor.isEditable
    || session.from < 0
    || session.to < session.from + 2
    || session.to > doc.content.size
  ) {
    return null;
  }

  const $from = doc.resolve(session.from);
  const $to = doc.resolve(session.to);
  if (!$from.parent.isTextblock || $from.parent !== $to.parent) {
    return null;
  }
  if (doc.textBetween(session.from, session.from + 2, '', '') !== '[[') {
    return null;
  }

  return doc.textBetween(session.from + 2, session.to, '', '');
}

function internalLinkQuery(editor: Editor, session: InternalLinkSession): string | null {
  const { selection } = editor.state;
  if (
    !selection.empty
    || selection.from < session.from + 2
    || selection.from > session.to
  ) {
    return null;
  }
  return internalLinkTextInRange(editor, session);
}

function canStartInternalLink(editor: Editor): boolean {
  const { doc, selection } = editor.state;
  if (!selection.empty || selection.from <= 0) {
    return false;
  }
  const previousPosition = selection.from - 1;
  const $previous = doc.resolve(previousPosition);
  if (!$previous.parent.isTextblock || $previous.parent !== selection.$from.parent) {
    return false;
  }
  return doc.textBetween(previousPosition, selection.from, '', '') === '[';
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

function runSlashCommand(
  editor: Editor,
  itemId: SlashItemId,
  session: SlashSession,
  requestAsset: (kind: AssetUploadKind) => void,
): boolean {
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
    case 'diagram':
      return chain.insertContent({ type: 'diagram' }).run();
    case 'columns-2':
      return chain.setColumns(2).run();
    case 'columns-3':
      return chain.setColumns(3).run();
    case 'details':
      return chain.setDetails().run();
    case 'table':
      return chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case 'callout':
      return chain.wrapIn('callout', { kind: 'note' }).run();
    case 'code-block':
      return chain.setNode('codeBlock', idAttributes).run();
    case 'image':
    case 'attachment':
      if (!chain.run()) return false;
      requestAsset(itemId);
      return true;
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

function insertInternalLink(
  editor: Editor,
  item: InternalLinkItem,
  session: InternalLinkSession,
): boolean {
  if (!editor.isEditable || internalLinkQuery(editor, session) === null) {
    return false;
  }
  return editor
    .chain()
    .focus()
    .deleteRange({ from: session.from, to: session.to })
    .insertInternalLink({
      targetDocumentId: item.documentId,
      targetBlockId: null,
      label: item.label,
    })
    .run();
}

function menuPosition(
  editor: Editor,
  session: SlashSession | InternalLinkSession,
): { left: number; top: number } {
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
  documentId,
  workspaceId,
  content,
  onChange,
  editable = true,
  ariaLabel = '正文编辑器',
  onCompositionChange,
  internalLinkItems = emptyInternalLinkItems,
  onOpenInternalLink,
  targetBlockId,
  blockNavigationToken,
  onBlockTargetMissing,
  assetApi,
  onPendingUploadsChange,
}: DocumentEditorProps) {
  const apiClient = useApiClient();
  const defaultAssetApi = useMemo(() => createAssetApi(apiClient), [apiClient]);
  const [uploadController] = useState(() => new AssetUploadController(assetApi ?? defaultAssetApi));
  const [editorExtensions] = useState(() => [
    ...createEditorExtensions({
      callout: createCalloutNodeViewExtension(),
      diagram: createDiagramNodeViewExtension(),
      columns: createColumnsNodeViewExtension(),
      codeBlock: createCodeBlockNodeViewExtension(),
    }).filter((extension) => (
      extension.name !== 'assetImage' && extension.name !== 'attachment'
    )),
    ...createAssetNodeViewExtensions(),
    createAssetUploadExtension(uploadController),
    ClipboardExtension.configure({ workspaceId }),
    BlockTarget,
  ]);
  const [initialContent] = useState(() => normalizeDocument(content));
  const [slashSession, setSlashSession] = useState<SlashSession | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [internalLinkSession, setInternalLinkSession] = useState<InternalLinkSession | null>(null);
  const [internalLinkSelectedIndex, setInternalLinkSelectedIndex] = useState(0);
  const slashSessionRef = useRef<SlashSession | null>(null);
  const selectedIndexRef = useRef(0);
  const internalLinkSessionRef = useRef<InternalLinkSession | null>(null);
  const internalLinkSelectedIndexRef = useRef(0);
  const internalLinkItemsRef = useRef(internalLinkItems);
  const editorRef = useRef<Editor | null>(null);
  const composingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onCompositionChangeRef = useRef(onCompositionChange);
  const onOpenInternalLinkRef = useRef(onOpenInternalLink);
  const onBlockTargetMissingRef = useRef(onBlockTargetMissing);
  const lastNormalizationNotificationRef = useRef<EditorDocument | null>(null);
  const imagePickerRef = useRef<HTMLInputElement | null>(null);
  const attachmentPickerRef = useRef<HTMLInputElement | null>(null);
  const pendingDiagrams = useRef(new Set<string>());
  const onPendingUploadsChangeRef = useRef(onPendingUploadsChange);
  onChangeRef.current = onChange;
  onCompositionChangeRef.current = onCompositionChange;
  onOpenInternalLinkRef.current = onOpenInternalLink;
  onBlockTargetMissingRef.current = onBlockTargetMissing;
  onPendingUploadsChangeRef.current = onPendingUploadsChange;
  internalLinkItemsRef.current = internalLinkItems;
  const onDiagramPending = useCallback((blockId: string, pending: boolean) => {
    if (pending) pendingDiagrams.current.add(blockId); else pendingDiagrams.current.delete(blockId);
    onPendingUploadsChangeRef.current?.(pendingDiagrams.current.size > 0 || uploadController.hasUnfinishedUploads());
  }, [uploadController]);
  const diagramServices = useMemo(() => ({ assetApi: assetApi ?? defaultAssetApi, onPending: onDiagramPending }), [assetApi, defaultAssetApi, onDiagramPending]);

  const requestAsset = (kind: AssetUploadKind) => {
    (kind === 'image' ? imagePickerRef.current : attachmentPickerRef.current)?.click();
  };

  const uploadFile = (file: File, kind: AssetUploadKind, position?: number) => {
    const currentEditor = editorRef.current;
    if (currentEditor === null || !currentEditor.isEditable) return;
    startAssetUpload(currentEditor, uploadController, file, kind, position);
    currentEditor.commands.focus();
  };

  const updateSlashSession = (session: SlashSession | null) => {
    slashSessionRef.current = session;
    setSlashSession(session);
  };

  const updateSelectedIndex = (index: number) => {
    selectedIndexRef.current = index;
    setSelectedIndex(index);
  };

  const updateInternalLinkSession = (session: InternalLinkSession | null) => {
    internalLinkSessionRef.current = session;
    setInternalLinkSession(session);
  };

  const updateInternalLinkSelectedIndex = (index: number) => {
    internalLinkSelectedIndexRef.current = index;
    setInternalLinkSelectedIndex(index);
  };

  const editor = useEditor({
    immediatelyRender: true,
    extensions: editorExtensions,
    content: initialContent,
    editable,
    editorProps: {
      attributes: {
        class: 'document-editor-content',
        role: 'textbox',
        'aria-label': ariaLabel,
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

        const currentInternalLinkSession = internalLinkSessionRef.current;
        if (currentInternalLinkSession !== null) {
          const query = internalLinkQuery(currentEditor, currentInternalLinkSession);
          if (query === null) {
            updateInternalLinkSession(null);
            updateInternalLinkSelectedIndex(0);
            return false;
          }

          const items = filterInternalLinkItems(internalLinkItemsRef.current, query);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (items.length > 0) {
              const direction = event.key === 'ArrowDown' ? 1 : -1;
              updateInternalLinkSelectedIndex(
                (internalLinkSelectedIndexRef.current + direction + items.length) % items.length,
              );
            }
            return true;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            const item = items[internalLinkSelectedIndexRef.current];
            if (
              item !== undefined
              && insertInternalLink(currentEditor, item, currentInternalLinkSession)
            ) {
              updateInternalLinkSession(null);
              updateInternalLinkSelectedIndex(0);
            }
            return true;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            updateInternalLinkSession(null);
            updateInternalLinkSelectedIndex(0);
            return true;
          }
          if (event.key === 'Backspace') {
            event.preventDefault();
            const cursor = currentEditor.state.selection.from;
            if (cursor > currentInternalLinkSession.from) {
              currentEditor.commands.deleteRange({ from: cursor - 1, to: cursor });
            }
            updateInternalLinkSelectedIndex(0);
            return true;
          }
          if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
            event.preventDefault();
            currentEditor.commands.insertContent(event.key);
            updateInternalLinkSelectedIndex(0);
            return true;
          }
          return false;
        }

        const currentSlashSession = slashSessionRef.current;
        if (currentSlashSession !== null) {
          const query = slashQuery(currentEditor, currentSlashSession);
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
              const result = runSlashCommand(currentEditor, item.id, currentSlashSession, requestAsset);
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
            if (cursor > currentSlashSession.from) {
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
        }

        if (event.metaKey || event.ctrlKey || event.altKey) {
          return false;
        }
        if (event.key === '/') {
          event.preventDefault();
          const from = currentEditor.state.selection.from;
          currentEditor.commands.insertContent('/');
          updateSelectedIndex(0);
          updateSlashSession({ from, to: currentEditor.state.selection.from });
          return true;
        }
        if (event.key === '[' && canStartInternalLink(currentEditor)) {
          event.preventDefault();
          const from = currentEditor.state.selection.from - 1;
          currentEditor.commands.insertContent('[');
          updateInternalLinkSelectedIndex(0);
          updateInternalLinkSession({ from, to: currentEditor.state.selection.from });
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
          const currentSlashSession = slashSessionRef.current;
          if (
            currentEditor !== null
            && currentSlashSession !== null
            && slashQuery(currentEditor, currentSlashSession) !== null
          ) {
            updateSlashSession({ ...currentSlashSession });
            updateSelectedIndex(0);
          } else if (currentSlashSession !== null) {
            updateSlashSession(null);
            updateSelectedIndex(0);
          }
          const currentInternalLinkSession = internalLinkSessionRef.current;
          if (
            currentEditor !== null
            && currentInternalLinkSession !== null
            && internalLinkQuery(currentEditor, currentInternalLinkSession) !== null
          ) {
            updateInternalLinkSession({ ...currentInternalLinkSession });
            updateInternalLinkSelectedIndex(0);
          } else if (currentInternalLinkSession !== null) {
            updateInternalLinkSession(null);
            updateInternalLinkSelectedIndex(0);
          }
          return false;
        },
        blur: () => {
          updateSlashSession(null);
          updateSelectedIndex(0);
          updateInternalLinkSession(null);
          updateInternalLinkSelectedIndex(0);
          return false;
        },
        click: (_view, event) => {
          const target = event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-internal-link]')
            : null;
          const targetDocumentId = target?.dataset.targetDocumentId;
          if (target === null || targetDocumentId === undefined) {
            return false;
          }
          event.preventDefault();
          const targetBlockId = target.dataset.targetBlockId;
          onOpenInternalLinkRef.current?.(
            targetDocumentId,
            targetBlockId === undefined || targetBlockId.length === 0 ? undefined : targetBlockId,
          );
          return true;
        },
      },
      handlePaste: (_view, event) => {
        const image = [...(event.clipboardData?.files ?? [])]
          .find((file) => file.type.startsWith('image/'));
        if (image === undefined) return false;
        event.preventDefault();
        uploadFile(image, 'image');
        return true;
      },
      handleDrop: (view, event) => {
        const file = [...(event.dataTransfer?.files ?? [])][0];
        if (file === undefined) return false;
        const kind: AssetUploadKind = file.type.startsWith('image/') ? 'image' : 'attachment';
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        event.preventDefault();
        uploadFile(file, kind, position);
        return true;
      },
    },
    onCreate: ({ editor: createdEditor }) => {
      editorRef.current = createdEditor;
    },
    onUpdate: ({ editor: updatedEditor }) => {
      if (updatedEditor.isEditable) {
        onChangeRef.current(parseEditorDocument(updatedEditor.getJSON()));
      }
    },
    onTransaction: ({ editor: updatedEditor, transaction, appendedTransactions }) => {
      const documentChanged = transaction.docChanged
        || appendedTransactions.some((appendedTransaction) => appendedTransaction.docChanged);

      const currentSlashSession = slashSessionRef.current;
      if (currentSlashSession !== null) {
        const mappedSlashSession = [transaction, ...appendedTransactions].reduce<SlashSession>(
          (session, currentTransaction) => ({
            from: currentTransaction.mapping.map(session.from, -1),
            to: currentTransaction.mapping.map(session.to, 1),
          }),
          currentSlashSession,
        );
        const nextSlashQuery = composingRef.current
          ? slashTextInRange(updatedEditor, mappedSlashSession)
          : slashQuery(updatedEditor, mappedSlashSession);
        if (nextSlashQuery === null) {
          updateSlashSession(null);
          updateSelectedIndex(0);
        } else if (
          documentChanged
          || mappedSlashSession.from !== currentSlashSession.from
          || mappedSlashSession.to !== currentSlashSession.to
        ) {
          updateSlashSession(mappedSlashSession);
          updateSelectedIndex(0);
        }
      }

      const currentInternalLinkSession = internalLinkSessionRef.current;
      if (currentInternalLinkSession !== null) {
        const mappedInternalLinkSession = [transaction, ...appendedTransactions]
          .reduce<InternalLinkSession>(
            (session, currentTransaction) => ({
              from: currentTransaction.mapping.map(session.from, -1),
              to: currentTransaction.mapping.map(session.to, 1),
            }),
            currentInternalLinkSession,
          );
        const nextInternalLinkQuery = composingRef.current
          ? internalLinkTextInRange(updatedEditor, mappedInternalLinkSession)
          : internalLinkQuery(updatedEditor, mappedInternalLinkSession);
        if (nextInternalLinkQuery === null) {
          updateInternalLinkSession(null);
          updateInternalLinkSelectedIndex(0);
        } else if (
          documentChanged
          || mappedInternalLinkSession.from !== currentInternalLinkSession.from
          || mappedInternalLinkSession.to !== currentInternalLinkSession.to
        ) {
          updateInternalLinkSession(mappedInternalLinkSession);
          updateInternalLinkSelectedIndex(0);
        }
      }
    },
  });
  editorRef.current = editor;

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!uploadController.hasUnfinishedUploads() && pendingDiagrams.current.size === 0) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const syncPendingState = () => {
      onPendingUploadsChangeRef.current?.(uploadController.hasUnfinishedUploads() || pendingDiagrams.current.size > 0);
    };
    const unsubscribe = uploadController.subscribe(syncPendingState);
    window.addEventListener('beforeunload', warnBeforeUnload);
    syncPendingState();
    return () => {
      unsubscribe();
      window.removeEventListener('beforeunload', warnBeforeUnload);
      uploadController.dispose();
    };
  }, [uploadController]);

  useEffect(() => {
    const changed = editor.isEditable !== editable;
    editor.setEditable(editable, false);
    if (changed && editable) {
      // Refresh selection decorations after a read-only draft check without changing content.
      editor.view.dispatch(editor.state.tr.setSelection(editor.state.selection));
    }
    if (!editable) {
      updateSlashSession(null);
      updateSelectedIndex(0);
      updateInternalLinkSession(null);
      updateInternalLinkSelectedIndex(0);
    }
  }, [editable, editor]);

  useEffect(() => {
    const normalizedContent = normalizeDocument(content);
    // Parsed JSON may reorder text/marks keys or omit default attributes. Compare
    // ProseMirror content so a local echo cannot replace the document and map undo away.
    if (!editor.state.doc.eq(editor.schema.nodeFromJSON(normalizedContent))) {
      updateSlashSession(null);
      updateSelectedIndex(0);
      updateInternalLinkSession(null);
      updateInternalLinkSelectedIndex(0);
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

  useEffect(() => {
    const storage = (editor.storage as unknown as Record<string, BlockTargetStorage>)[
      BlockTarget.name
    ]!;
    const clearTarget = () => {
      if (storage.targetBlockId === targetBlockId) {
        storage.targetBlockId = null;
        editor.commands.updateDecorations(BlockTarget.name);
      }
    };

    storage.targetBlockId = null;
    editor.commands.updateDecorations(BlockTarget.name);
    if (targetBlockId === undefined) {
      onBlockTargetMissingRef.current?.(false);
      return undefined;
    }

    const target = editor.view.dom.querySelector<HTMLElement>(
      `[data-blockid="${CSS.escape(targetBlockId)}"]`,
    );
    if (target === null) {
      onBlockTargetMissingRef.current?.(true);
      return clearTarget;
    }

    onBlockTargetMissingRef.current?.(false);
    revealDetails(target);
    // Commit removal before reapplying the same animation during a repeated navigation.
    void target.offsetWidth;
    storage.targetBlockId = targetBlockId;
    editor.commands.updateDecorations(BlockTarget.name);
    target.scrollIntoView({ block: 'center' });
    target.addEventListener('animationend', clearTarget, { once: true });
    const fallback = globalThis.setTimeout(clearTarget, 1_600);
    return () => {
      globalThis.clearTimeout(fallback);
      target.removeEventListener('animationend', clearTarget);
      clearTarget();
    };
  }, [editor, targetBlockId, blockNavigationToken]);

  const currentSlashQuery = slashSession === null ? null : slashQuery(editor, slashSession);
  const filteredItems = useMemo(
    () => filterSlashItems(currentSlashQuery ?? ''),
    [currentSlashQuery],
  );
  const safeSelectedIndex = filteredItems.length === 0
    ? 0
    : Math.min(selectedIndex, filteredItems.length - 1);
  const slashMenuOpen = editable && slashSession !== null && currentSlashQuery !== null;
  const currentInternalLinkQuery = internalLinkSession === null
    ? null
    : internalLinkQuery(editor, internalLinkSession);
  const filteredInternalLinkItems = useMemo(
    () => filterInternalLinkItems(internalLinkItems, currentInternalLinkQuery ?? ''),
    [currentInternalLinkQuery, internalLinkItems],
  );
  const safeInternalLinkSelectedIndex = filteredInternalLinkItems.length === 0
    ? 0
    : Math.min(internalLinkSelectedIndex, filteredInternalLinkItems.length - 1);
  const internalLinkMenuOpen = editable
    && internalLinkSession !== null
    && currentInternalLinkQuery !== null;

  useEffect(() => {
    const editorElement = editor.view.dom;
    const selectedSlashItem = slashMenuOpen ? filteredItems[safeSelectedIndex] : undefined;
    const selectedInternalLinkItem = internalLinkMenuOpen
      ? filteredInternalLinkItems[safeInternalLinkSelectedIndex]
      : undefined;
    if (!slashMenuOpen && !internalLinkMenuOpen) {
      editorElement.removeAttribute('aria-controls');
      editorElement.removeAttribute('aria-activedescendant');
      return;
    }

    editorElement.setAttribute(
      'aria-controls',
      internalLinkMenuOpen ? 'internal-link-menu' : 'slash-menu',
    );
    if (selectedInternalLinkItem !== undefined) {
      editorElement.setAttribute(
        'aria-activedescendant',
        `internal-link-item-${selectedInternalLinkItem.documentId}`,
      );
    } else if (selectedSlashItem !== undefined) {
      editorElement.setAttribute('aria-activedescendant', `slash-item-${selectedSlashItem.id}`);
    } else {
      editorElement.removeAttribute('aria-activedescendant');
    }

    return () => {
      editorElement.removeAttribute('aria-controls');
      editorElement.removeAttribute('aria-activedescendant');
    };
  }, [
    editor,
    filteredInternalLinkItems,
    filteredItems,
    internalLinkMenuOpen,
    safeInternalLinkSelectedIndex,
    safeSelectedIndex,
    slashMenuOpen,
  ]);

  const selectSlashItem = (item: SlashItem) => {
    const session = slashSessionRef.current;
    if (session === null || composingRef.current || !editor.isEditable) {
      return;
    }
    if (runSlashCommand(editor, item.id, session, requestAsset)) {
      updateSlashSession(null);
      updateSelectedIndex(0);
    }
  };

  const selectInternalLinkItem = (item: InternalLinkItem) => {
    const session = internalLinkSessionRef.current;
    if (session === null || composingRef.current || !editor.isEditable) {
      return;
    }
    if (insertInternalLink(editor, item, session)) {
      updateInternalLinkSession(null);
      updateInternalLinkSelectedIndex(0);
    }
  };

  return (
    <div className="document-editor" data-editable={editable}>
      {editable ? (
        <>
          <input
            ref={imagePickerRef}
            className="asset-file-input"
            data-asset-kind="image"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file !== undefined) uploadFile(file, 'image');
            }}
          />
          <input
            ref={attachmentPickerRef}
            className="asset-file-input"
            data-asset-kind="attachment"
            type="file"
            accept="application/pdf,text/plain,text/markdown,text/csv,application/json,application/zip,.md,.csv,.json,.zip"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file !== undefined) uploadFile(file, 'attachment');
            }}
          />
        </>
      ) : null}
      {editable ? <FormatToolbar editor={editor} isComposing={() => composingRef.current} requestAsset={requestAsset} /> : null}
      <DiagramServicesProvider value={diagramServices}><EditorContent editor={editor} /></DiagramServicesProvider>
      <PagePreview editor={editor} {...(onOpenInternalLink ? { onOpenDocument: onOpenInternalLink } : {})} />
      {editable ? <TableToolbar editor={editor} isComposing={() => composingRef.current} /> : null}
      {editable ? (
        <SelectionToolbar editor={editor} isComposing={() => composingRef.current} />
      ) : null}
      {editable ? <BlockControls documentId={documentId} editor={editor} isComposing={() => composingRef.current} /> : null}
      {!slashMenuOpen || slashSession === null ? null : (
        <SlashMenu
          items={filteredItems}
          selectedIndex={safeSelectedIndex}
          position={menuPosition(editor, slashSession)}
          onSelect={selectSlashItem}
        />
      )}
      {!internalLinkMenuOpen || internalLinkSession === null ? null : (
        <InternalLinkMenu
          items={filteredInternalLinkItems}
          selectedIndex={safeInternalLinkSelectedIndex}
          position={menuPosition(editor, internalLinkSession)}
          onSelect={selectInternalLinkItem}
        />
      )}
    </div>
  );
}
