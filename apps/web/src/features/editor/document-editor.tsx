import {
  BlockTarget,
  type BlockTargetStorage,
  captureInsertionTarget,
  type EditorInsertionTarget,
  mapInsertionTarget,
  isCurrentInsertionTarget,
  type SlashSession,
  createEditorExtensions,
  type EditorDocument,
  parseEditorDocument,
  repairMissingBlockIds,
} from '@dontskb/editor';
import { type Editor, EditorContent, useEditor } from '@tiptap/react';
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { type AssetApi, createAssetApi } from '../assets/asset-api';
import { createAssetNodeViewExtensions, ImageReplacementServicesProvider } from '../assets/asset-node-view';
import { AssetUploadController, type AssetUploadKind } from '../assets/asset-upload-controller';
import { createDiagramNodeViewExtension, DiagramServicesProvider } from '../diagrams/diagram-node-view';
import { documentLinkTarget } from '@dontskb/editor';
import { HtmlDialog } from '../html/html-dialog';
import { createHtmlNodeViewExtension } from '../html/html-node-view';
import { HtmlServicesProvider } from '../html/html-services';
import { ClipboardExtension } from './clipboard/clipboard-extension';
import { EditorEditabilityProvider } from './editability-context';
import { FindReplacePanel } from './find-replace-panel';
import { createAssetUploadExtension, startAssetUpload } from './insertion/asset-upload-extension';
import { useHtmlInsertionSession } from './insertion/use-html-insertion-session';
import { menuAnchor } from './menus/menu-anchor';
import type { InternalLinkItem } from './menus/internal-link-items';
import { InternalLinkMenu } from './menus/internal-link-menu';
import { SlashMenu } from './menus/slash-menu';
import { useEditorMenuSession } from './menus/use-editor-menu-session';
import { createCalloutNodeViewExtension } from './node-views/callout-node-view';
import { createCodeBlockNodeViewExtension } from './node-views/code-block-node-view';
import { createColumnsNodeViewExtension } from './node-views/columns-node-view';
import { PagePreview } from './page-preview';
import { revealDetails } from '@dontskb/editor/browser/reveal-details';
import { AskAgentContext } from './selection/ask-agent-context';
import { BlockControls } from './selection/block-controls';
import { EDITOR_AI_INTENTS, type EditorAiIntent } from '@dontskb/editor/browser/editor-ai-intents';
import { EditorToolbarHost } from './toolbars/format-toolbar';

declare module '@tiptap/react' {
  interface Storage {
    blockTarget: BlockTargetStorage;
  }
}
import { LinkHoverCard } from './toolbars/link-hover-card';
import { SelectionToolbar } from './toolbars/selection-toolbar';
import { TableToolbar } from './toolbars/table-toolbar';
import { useEmptyEditorHint } from './use-empty-editor-hint';

interface DocumentEditorProps {
  documentId?: string | undefined;
  workspaceId?: string | undefined;
  content: EditorDocument;
  onChange: (document: EditorDocument) => void;
  editable?: boolean;
  focusOnReady?: boolean;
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

const emptyInternalLinkItems: readonly InternalLinkItem[] = [];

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

export function DocumentEditor({
  documentId,
  workspaceId,
  content,
  onChange,
  editable = true,
  focusOnReady = false,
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
  const publishToolbar = useContext(EditorToolbarHost);
  const askAgent = useContext(AskAgentContext);
  const askAgentRef = useRef(askAgent);
  askAgentRef.current = askAgent;
  const [findOpen, setFindOpen] = useState(false);
  const apiClient = useBackendClient();
  const defaultAssetApi = useMemo(() => createAssetApi(apiClient), [apiClient]);
  const [uploadController] = useState(() => new AssetUploadController(assetApi ?? defaultAssetApi));
  const [editorExtensions] = useState(() => [
    ...createEditorExtensions({
      callout: createCalloutNodeViewExtension(),
      diagram: createDiagramNodeViewExtension(),
      htmlEmbed: createHtmlNodeViewExtension(),
      columns: createColumnsNodeViewExtension(),
      codeBlock: createCodeBlockNodeViewExtension(),
    })
      .filter(extension => extension.name !== 'assetImage' && extension.name !== 'attachment')
      .map(extension =>
        extension.name === 'placeholder'
          ? extension.configure({
              placeholder: ({ node, editor: current }: { node: { type: { name: string } }; editor: Editor }) =>
                node.type.name === 'detailsSummary'
                  ? '折叠块标题'
                  : current.isEmpty
                    ? '开始写作，输入 / 插入内容，输入 [[ 链接页面…'
                    : '输入 / 打开命令菜单…',
            })
          : extension,
      ),
    ...createAssetNodeViewExtensions(),
    createAssetUploadExtension(uploadController),
    ClipboardExtension.configure({ workspaceId }),
    BlockTarget,
  ]);
  const [initialContent] = useState(() => normalizeDocument(content));
  const anonymousScope = useId();
  const owner = `${workspaceId ?? anonymousScope}:${documentId ?? anonymousScope}`;
  const ownerRef = useRef({ owner, editable });
  ownerRef.current = { owner, editable };
  const editorRef = useRef<Editor | null>(null);
  const composingRef = useRef(false);
  const { htmlSession, htmlInputError, setHtmlInputError, openHtml, mapHtmlTargets, closeHtml, submitHtml } =
    useHtmlInsertionSession({
      editorRef,
      ownerRef,
      owner,
      editable,
      composingRef,
    });
  const localEchoRef = useRef<{ content: EditorDocument; node: Editor['state']['doc'] } | null>(null);
  const onChangeRef = useRef(onChange);
  const onCompositionChangeRef = useRef(onCompositionChange);
  const onOpenInternalLinkRef = useRef(onOpenInternalLink);
  const onBlockTargetMissingRef = useRef(onBlockTargetMissing);
  const lastNormalizationNotificationRef = useRef<EditorDocument | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const imagePickerRef = useRef<HTMLInputElement | null>(null);
  const attachmentPickerRef = useRef<HTMLInputElement | null>(null);
  const pendingMedia = useRef(new Set<string>());
  const onPendingUploadsChangeRef = useRef(onPendingUploadsChange);
  onChangeRef.current = onChange;
  onCompositionChangeRef.current = onCompositionChange;
  onOpenInternalLinkRef.current = onOpenInternalLink;
  onBlockTargetMissingRef.current = onBlockTargetMissing;
  onPendingUploadsChangeRef.current = onPendingUploadsChange;
  const onMediaPending = useCallback(
    (blockId: string, pending: boolean) => {
      if (pending) pendingMedia.current.add(blockId);
      else pendingMedia.current.delete(blockId);
      onPendingUploadsChangeRef.current?.(pendingMedia.current.size > 0 || uploadController.hasUnfinishedUploads());
    },
    [uploadController],
  );
  const diagramServices = useMemo(
    () => ({ assetApi: assetApi ?? defaultAssetApi, onPending: onMediaPending }),
    [assetApi, defaultAssetApi, onMediaPending],
  );

  const htmlServices = useMemo(
    () => ({
      workspaceId: workspaceId ?? anonymousScope,
      documentId: documentId ?? anonymousScope,
      assetApi: assetApi ?? defaultAssetApi,
      onPending: onMediaPending,
    }),
    [workspaceId, documentId, anonymousScope, assetApi, defaultAssetApi, onMediaPending],
  );
  const isComposing = useCallback(() => composingRef.current, []);
  const requestAiFromSlash = useCallback((intent?: EditorAiIntent) => {
    const currentEditor = editorRef.current;
    const agent = askAgentRef.current;
    if (!currentEditor || !agent || composingRef.current) return;
    const { $from, from } = currentEditor.state.selection;
    const blockStart = $from.depth > 0 ? $from.start() : from;
    const blockEnd = $from.depth > 0 ? $from.end() : from;
    const blockText = $from.parent.isTextblock ? $from.parent.textContent.trim() : '';
    agent.askAgent({
      text: blockText,
      from: blockText ? blockStart : from,
      to: blockText ? blockEnd : from,
      ...(intent ? { prompt: intent.prompt, autoSend: Boolean(blockText) } : {}),
    });
  }, []);
  const pendingPicker = useRef<{ kind: AssetUploadKind; owner: string; target: EditorInsertionTarget } | null>(null);
  const requestAsset = useCallback((kind: AssetUploadKind, slash: SlashSession) => {
    const current = editorRef.current;
    if (!current?.isEditable) return;
    const input = kind === 'image' ? imagePickerRef.current : attachmentPickerRef.current;
    if (!input) return;
    const target = captureInsertionTarget(current, slash);
    pendingPicker.current = { kind, owner: ownerRef.current.owner, target };
    input.oncancel = () => {
      target.valid = false;
    };
    input.click();
  }, []);

  const uploadFile = (file: File, kind: AssetUploadKind, position?: number) => {
    const currentEditor = editorRef.current;
    if (currentEditor === null || !currentEditor.isEditable) return;
    startAssetUpload(currentEditor, uploadController, file, kind, position);
    currentEditor.commands.focus();
  };

  function acceptFile(file: File | undefined, kind: AssetUploadKind) {
    const pending = pendingPicker.current;
    pendingPicker.current = null;
    if (!file) return;
    if (!pending) {
      uploadFile(file, kind);
      return;
    }
    const current = editorRef.current;
    if (
      pending.kind !== kind ||
      pending.owner !== ownerRef.current.owner ||
      !current ||
      composingRef.current ||
      current.view.composing ||
      !isCurrentInsertionTarget(current, pending.target)
    )
      return;
    const slash = pending.target.slash!;
    if (current.commands.deleteRange(slash)) uploadFile(file, kind, slash.from);
  }

  const hasAskAgent = askAgent !== null;
  const {
    slashSession,
    currentSlashQuery,
    filteredItems,
    safeSelectedIndex,
    slashMenuOpen,
    internalLinkSession,
    currentInternalLinkQuery,
    filteredInternalLinkItems,
    safeInternalLinkSelectedIndex,
    internalLinkMenuOpen,
    menuHandlersRef,
    resetMenuSessions,
    selectSlashItem,
    selectSlashAiIntent,
    selectInternalLinkItem,
  } = useEditorMenuSession({
    editorRef,
    editable,
    composingRef,
    internalLinkItems,
    hasAskAgent,
    askAgentRef,
    requestAsset,
    openHtml,
    requestAiFromSlash: () => requestAiFromSlash(),
  });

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
        return currentEditor ? menuHandlersRef.current.handleKeyDown(currentEditor, event) : false;
      },
      handleDOMEvents: {
        keydown: (_view, event) => isImeComposing(event) || composingRef.current,
        compositionstart: () => {
          composingRef.current = true;
          menuHandlersRef.current.onCompositionStart();
          onCompositionChangeRef.current?.(true);
          return false;
        },
        compositionend: (_view, event) => {
          composingRef.current = false;
          onCompositionChangeRef.current?.(false);
          menuHandlersRef.current.onCompositionEnd(editorRef.current, event);
          return false;
        },
        blur: () => {
          menuHandlersRef.current.onBlur();
          return false;
        },
        click: (_view, event) => {
          if (
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            composingRef.current ||
            !onOpenInternalLinkRef.current
          )
            return false;
          const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
          if (!target || !_view.dom.contains(target)) return false;
          const referenceId = target.dataset.targetDocumentId;
          // Normal hyperlink text remains editable; the atomic [[page]] reference
          // keeps its existing click-to-open behavior in either mode.
          if (!referenceId && _view.editable) return false;
          const destination = referenceId
            ? { documentId: referenceId, block: target.dataset.targetBlockId || undefined }
            : documentLinkTarget(target.getAttribute('href') ?? '', getPlatform().apiOrigin);
          if (!destination) return false;
          event.preventDefault();
          onOpenInternalLinkRef.current?.(destination.documentId, destination.block);
          return true;
        },
      },
      handlePaste: (_view, event) => {
        const image = [...(event.clipboardData?.files ?? [])].find(file => file.type.startsWith('image/'));
        if (image === undefined) return false;
        event.preventDefault();
        uploadFile(image, 'image');
        return true;
      },
      handleDrop: (view, event) => {
        const file = [...(event.dataTransfer?.files ?? [])][0];
        if (file === undefined) return false;
        if (/\.html?$/i.test(file.name) || file.type === 'text/html') {
          event.preventDefault();
          const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          if (position === undefined) {
            setHtmlInputError('无法确定拖放位置，请在正文选择位置后重试。');
            return true;
          }
          void openHtml({ file, position });
          return true;
        }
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
        const content = parseEditorDocument(updatedEditor.getJSON());
        localEchoRef.current = { content, node: updatedEditor.state.doc };
        onChangeRef.current(content);
      }
    },
    onTransaction: ({ editor: updatedEditor, transaction, appendedTransactions }) => {
      const transactions = [transaction, ...appendedTransactions];
      mapHtmlTargets(transactions);
      if (pendingPicker.current) {
        for (const change of transactions) mapInsertionTarget(pendingPicker.current.target, change);
      }
      const documentChanged = transactions.some(currentTransaction => currentTransaction.docChanged);
      menuHandlersRef.current.syncOnTransaction(updatedEditor, transactions, documentChanged);
    },
  });
  editorRef.current = editor;
  const didFocusOnReady = useRef(false);
  useEffect(() => {
    if (!focusOnReady || !editable || didFocusOnReady.current) return;
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed || !editor.isEditable || document.querySelector('dialog[open], [aria-modal="true"]'))
        return;
      didFocusOnReady.current = true;
      // The writer may have already placed the cursor or started naming the page.
      if (editor.isFocused || document.activeElement?.matches('input, textarea, [contenteditable="true"]')) return;
      editor.commands.focus('start', { scrollIntoView: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, editable, focusOnReady]);

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!uploadController.hasUnfinishedUploads() && pendingMedia.current.size === 0) return;
      event.preventDefault();
    };
    const syncPendingState = () => {
      onPendingUploadsChangeRef.current?.(uploadController.hasUnfinishedUploads() || pendingMedia.current.size > 0);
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

  useEmptyEditorHint(editor, editable);

  useLayoutEffect(() => {
    const changed = editor.isEditable !== editable;
    const browserSelection = window.getSelection();
    const retainedRange =
      changed &&
      !editable &&
      browserSelection?.rangeCount === 1 &&
      editor.view.dom.contains(browserSelection.getRangeAt(0).commonAncestorContainer)
        ? browserSelection.getRangeAt(0).cloneRange()
        : null;
    editor.setEditable(editable, false);
    if (changed && editable) {
      // Refresh selection decorations after a read-only draft check without changing content.
      editor.view.dispatch(editor.state.tr.setSelection(editor.state.selection));
    }
    if (!editable) {
      if (pendingPicker.current) pendingPicker.current.target.valid = false;
      resetMenuSessions();
    }
    if (retainedRange) {
      requestAnimationFrame(() => {
        if (!retainedRange.commonAncestorContainer.isConnected) return;
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(retainedRange);
      });
    }
  }, [editable, editor, resetMenuSessions]);

  useEffect(() => {
    // The session echoes the exact snapshot we emitted. Its immutable document
    // is already current; rebuilding it would repeat whole-document work.
    if (localEchoRef.current?.content === content && localEchoRef.current.node === editor.state.doc) return;
    const normalizedContent = normalizeDocument(content);
    // Parsed JSON may reorder text/marks keys or omit default attributes. Compare
    // ProseMirror content so a local echo cannot replace the document and map undo away.
    if (!editor.state.doc.eq(editor.schema.nodeFromJSON(normalizedContent))) {
      resetMenuSessions();
      editor.chain().setContent(normalizedContent, { emitUpdate: false }).setMeta('addToHistory', false).run();
    }
    if (normalizedContent !== content && lastNormalizationNotificationRef.current !== normalizedContent) {
      lastNormalizationNotificationRef.current = normalizedContent;
      onChangeRef.current(parseEditorDocument(editor.getJSON()));
    }
  }, [content, editor, resetMenuSessions]);

  useEffect(() => {
    const storage = editor.storage.blockTarget;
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

    const target = editor.view.dom.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(targetBlockId)}"]`);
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
    target.scrollIntoView({ block: /^H[1-6]$/.test(target.tagName) ? 'start' : 'center' });
    target.addEventListener('animationend', clearTarget, { once: true });
    const fallback = globalThis.setTimeout(clearTarget, 1_600);
    return () => {
      globalThis.clearTimeout(fallback);
      target.removeEventListener('animationend', clearTarget);
      clearTarget();
    };
  }, [editor, targetBlockId, blockNavigationToken]);

  useEffect(() => {
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let highlighted: HTMLElement | undefined;
    const clear = () => {
      highlighted?.classList.remove('document-restored-flash');
      highlighted = undefined;
      if (timer !== undefined) clearTimeout(timer);
    };
    const restored = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail?.documentId !== documentId) return;
      cancelAnimationFrame(frame);
      clear();
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        if (editor.view.dom.closest('dialog, [role="dialog"]')) return;
        const scrollRegion = editor.view.dom.closest('.workspace-main');
        const bounds = scrollRegion?.getBoundingClientRect();
        const header = scrollRegion?.querySelector('.workspace-topbar')?.getBoundingClientRect();
        const top = Math.max(0, bounds?.top ?? 0, header?.bottom ?? 0);
        const bottom = Math.min(innerHeight, bounds?.bottom ?? innerHeight);
        highlighted = Array.from(editor.view.dom.querySelectorAll<HTMLElement>(':scope > [data-blockid]')).find(
          block => {
            const rect = block.getBoundingClientRect();
            return rect.bottom > top && rect.top < bottom;
          },
        );
        // Visual feedback only: restoration must retain scroll, focus and editor selection.
        highlighted?.classList.add('document-restored-flash');
        timer = setTimeout(clear, 1500);
      });
    };
    window.addEventListener('dontskb:document-restored', restored);
    return () => {
      window.removeEventListener('dontskb:document-restored', restored);
      cancelAnimationFrame(frame);
      clear();
    };
  }, [editor, documentId]);

  const openFind = useCallback(() => {
    if (!editor?.isEditable || editor.isDestroyed || isComposing()) return;
    if (findInput.current) {
      findInput.current.focus({ preventScroll: true });
      findInput.current.select();
    } else {
      setFindOpen(true);
    }
  }, [editor, isComposing]);
  useLayoutEffect(() => {
    if (!publishToolbar || !editor || !editable) return;
    const binding = { editor, isComposing, openFind };
    publishToolbar(binding);
    return () => publishToolbar(current => (current === binding ? null : current));
  }, [publishToolbar, editor, editable, isComposing, openFind, documentId]);
  useEffect(() => {
    setFindOpen(false);
  }, [documentId, editable]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!editor?.isEditable || editor.isDestroyed || isImeComposing(event) || isComposing()) return;
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'f' &&
        editor.view.hasFocus()
      ) {
        event.preventDefault();
        openFind();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [editor, isComposing, openFind]);

  return (
    <EditorEditabilityProvider value={editable}>
      <div className="document-editor relative min-h-64" data-editable={editable}>
        {editable ? (
          <>
            <input
              key={`image-${owner}`}
              ref={imagePickerRef}
              className="asset-file-input sr-only pointer-events-none"
              data-asset-kind="image"
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              tabIndex={-1}
              aria-hidden="true"
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                acceptFile(file, 'image');
              }}
            />
            <input
              key={`attachment-${owner}`}
              ref={attachmentPickerRef}
              className="asset-file-input sr-only pointer-events-none"
              data-asset-kind="attachment"
              type="file"
              accept="application/pdf,text/plain,text/markdown,text/csv,application/json,application/zip,.md,.csv,.json,.zip"
              tabIndex={-1}
              aria-hidden="true"
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                acceptFile(file, 'attachment');
              }}
            />
          </>
        ) : null}
        {findOpen && editable ? (
          <FindReplacePanel
            editor={editor}
            input={findInput}
            isComposing={isComposing}
            onClose={() => setFindOpen(false)}
          />
        ) : null}
        <DiagramServicesProvider value={diagramServices}>
          <ImageReplacementServicesProvider value={diagramServices}>
            <HtmlServicesProvider value={htmlServices}>
              <EditorContent editor={editor} />
            </HtmlServicesProvider>
          </ImageReplacementServicesProvider>
        </DiagramServicesProvider>
        {htmlInputError ? (
          <p role="alert" className="text-sm text-kb-danger">
            {htmlInputError}
          </p>
        ) : null}
        {htmlSession && htmlSession.owner === owner && editable ? (
          <HtmlDialog
            draftKey={`html:${owner}:insert`}
            assetApi={assetApi ?? defaultAssetApi}
            {...(htmlSession.initial ? { initial: htmlSession.initial } : {})}
            onPending={pending => onMediaPending('__html-insertion', pending)}
            onClose={closeHtml}
            onSubmit={attrs => submitHtml(editor, htmlSession, attrs)}
          />
        ) : null}
        <PagePreview editor={editor} {...(onOpenInternalLink ? { onOpenDocument: onOpenInternalLink } : {})} />
        {editable ? (
          <LinkHoverCard
            editor={editor}
            isComposing={isComposing}
            appOrigin={getPlatform().apiOrigin}
            onOpenDocument={onOpenInternalLink}
          />
        ) : null}
        {editable ? <TableToolbar editor={editor} isComposing={isComposing} /> : null}
        {editable || documentId ? (
          <SelectionToolbar editor={editor} documentId={documentId} isComposing={isComposing} />
        ) : null}
        {editable ? <BlockControls documentId={documentId} editor={editor} isComposing={isComposing} /> : null}
        {!slashMenuOpen || slashSession === null ? null : (
          <SlashMenu
            items={filteredItems}
            query={currentSlashQuery ?? ''}
            selectedIndex={safeSelectedIndex}
            anchor={menuAnchor(editor, slashSession)}
            onSelect={selectSlashItem}
            aiIntents={hasAskAgent ? EDITOR_AI_INTENTS : undefined}
            onSelectAiIntent={intent => selectSlashAiIntent(() => requestAiFromSlash(intent))}
          />
        )}
        {!internalLinkMenuOpen || internalLinkSession === null ? null : (
          <InternalLinkMenu
            items={filteredInternalLinkItems}
            query={currentInternalLinkQuery ?? ''}
            selectedIndex={safeInternalLinkSelectedIndex}
            anchor={menuAnchor(editor, internalLinkSession)}
            onSelect={selectInternalLinkItem}
          />
        )}
      </div>
    </EditorEditabilityProvider>
  );
}
