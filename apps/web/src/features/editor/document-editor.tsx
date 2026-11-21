import {
  createEditorExtensions,
  type EditorDocument,
  parseEditorDocument,
  repairMissingBlockIds,
} from '@dontskb/editor';
import { type Editor, EditorContent, useEditor } from '@tiptap/react';
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { isImeComposing } from '../../ui/ime';
import { type AssetApi, createAssetApi } from '../assets/asset-api';
import { createAssetNodeViewExtensions, ImageReplacementServicesProvider } from '../assets/asset-node-view';
import { AssetUploadController, type AssetUploadKind } from '../assets/asset-upload-controller';
import { authSession } from '../auth/auth-client';
import { createDiagramNodeViewExtension, DiagramServicesProvider } from '../diagrams/diagram-node-view';
import { documentLinkTarget } from '../documents/references/document-link-target';
import { HtmlDialog, rememberHtmlDialogTrigger } from '../html/html-dialog';
import { type HtmlDraft } from '../html/html-draft-store';
import { decodeHtmlInput } from '../html/html-input';
import { createHtmlNodeViewExtension } from '../html/html-node-view';
import { HtmlServicesProvider } from '../html/html-services';
import { ClipboardExtension } from './clipboard/clipboard-extension';
import { EditorEditabilityProvider } from './editability-context';
import { FindReplacePanel } from './find-replace-panel';
import { createAssetUploadExtension, startAssetUpload } from './insertion/asset-upload-extension';
import {
  captureHtmlInsertionTarget,
  type HtmlInsertionTarget,
  insertHtmlAtTarget,
  mapHtmlInsertionTarget,
} from './insertion/html-insertion-target';
import {
  canStartInternalLink,
  canStartSlash,
  detectComposedMenuTrigger,
  type InternalLinkSession,
  insertInternalLink,
  internalLinkQuery,
  internalLinkTextInRange,
  menuAnchor,
  runSlashCommand,
  type SlashSession,
  slashQuery,
  slashTextInRange,
} from './menus/editor-menu-commands';
import { filterInternalLinkItems, type InternalLinkItem } from './menus/internal-link-items';
import { InternalLinkMenu } from './menus/internal-link-menu';
import { filterSlashItems, type SlashItem } from './menus/slash-items';
import { SlashMenu } from './menus/slash-menu';
import { createCalloutNodeViewExtension } from './node-views/callout-node-view';
import { createCodeBlockNodeViewExtension } from './node-views/code-block-node-view';
import { createColumnsNodeViewExtension } from './node-views/columns-node-view';
import { PagePreview } from './page-preview';
import { revealDetails } from './reveal-details';
import { AskAgentContext } from './selection/ask-agent-context';
import { BlockControls } from './selection/block-controls';
import { BlockTarget, type BlockTargetStorage } from './selection/block-target-extension';
import { EditorToolbarHost } from './toolbars/format-toolbar';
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
  const [htmlSession, setHtmlSession] = useState<{
    owner: string;
    target: HtmlInsertionTarget;
    initial?: HtmlDraft;
    sessionCurrent: () => boolean;
  } | null>(null);
  const htmlSessionRef = useRef(htmlSession);
  const htmlReadGeneration = useRef(0);
  const [htmlInputError, setHtmlInputError] = useState('');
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
  const pendingCompositionTriggerRef = useRef(false);
  const localEchoRef = useRef<{ content: EditorDocument; node: Editor['state']['doc'] } | null>(null);
  const onChangeRef = useRef(onChange);
  const onCompositionChangeRef = useRef(onCompositionChange);
  const onOpenInternalLinkRef = useRef(onOpenInternalLink);
  const onBlockTargetMissingRef = useRef(onBlockTargetMissing);
  const lastNormalizationNotificationRef = useRef<EditorDocument | null>(null);
  const imagePickerRef = useRef<HTMLInputElement | null>(null);
  const attachmentPickerRef = useRef<HTMLInputElement | null>(null);
  const pendingMedia = useRef(new Set<string>());
  const onPendingUploadsChangeRef = useRef(onPendingUploadsChange);
  onChangeRef.current = onChange;
  onCompositionChangeRef.current = onCompositionChange;
  onOpenInternalLinkRef.current = onOpenInternalLink;
  onBlockTargetMissingRef.current = onBlockTargetMissing;
  onPendingUploadsChangeRef.current = onPendingUploadsChange;
  internalLinkItemsRef.current = internalLinkItems;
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
  const openHtml = useCallback(
    async (options: { slash?: SlashSession; position?: number; file?: File; trigger?: HTMLElement } = {}) => {
      const currentEditor = editorRef.current;
      if (
        !currentEditor ||
        !currentEditor.isEditable ||
        !ownerRef.current.editable ||
        composingRef.current ||
        htmlSessionRef.current
      )
        return;
      const currentOwner = ownerRef.current.owner;
      const sessionCurrent = authSession.createSessionGuard();
      const request = ++htmlReadGeneration.current;
      let pending: NonNullable<typeof htmlSession> | undefined;
      let displayed = false;
      try {
        const target = captureHtmlInsertionTarget(currentEditor, options.slash, options.position);
        pending = { owner: currentOwner, target, sessionCurrent };
        htmlSessionRef.current = pending;
        rememberHtmlDialogTrigger(options.trigger ?? currentEditor.view.dom);
        let initial: HtmlDraft | undefined;
        if (options.file) {
          const bytes = new Uint8Array(await options.file.arrayBuffer());
          const input = decodeHtmlInput(bytes, options.file.name);
          if (
            request !== htmlReadGeneration.current ||
            ownerRef.current.owner !== currentOwner ||
            !ownerRef.current.editable ||
            currentEditor.isDestroyed ||
            !sessionCurrent()
          )
            return;
          const key = `html:${currentOwner}:insert`;
          initial = {
            key,
            version: 1,
            revision: crypto.randomUUID(),
            sourceRevision: crypto.randomUUID(),
            source: input.source,
            bytes,
            filename: input.filename,
            title: input.title,
            caption: '',
            height: 420,
            externalResources: true,
            updatedAt: Date.now(),
          };
        }
        if (
          request !== htmlReadGeneration.current ||
          ownerRef.current.owner !== currentOwner ||
          !ownerRef.current.editable ||
          currentEditor.isDestroyed ||
          !sessionCurrent()
        )
          return;
        setHtmlInputError('');
        const next = { owner: currentOwner, target, sessionCurrent, ...(initial ? { initial } : {}) };
        htmlSessionRef.current = next;
        setHtmlSession(next);
        displayed = true;
      } catch (error) {
        if (request === htmlReadGeneration.current && ownerRef.current.owner === currentOwner && sessionCurrent())
          setHtmlInputError(error instanceof Error ? error.message : '无法读取 HTML 文件，请重试。');
      } finally {
        if (!displayed && htmlSessionRef.current === pending) htmlSessionRef.current = null;
      }
    },
    [],
  );
  const isComposing = useCallback(() => composingRef.current, []);
  const requestAiFromSlash = useCallback(() => {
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
    });
  }, []);
  const requestAsset = useCallback((kind: AssetUploadKind) => {
    (kind === 'image' ? imagePickerRef.current : attachmentPickerRef.current)?.click();
  }, []);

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
        if (currentEditor === null || !currentEditor.isEditable || event.isComposing || composingRef.current) {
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
            if (item !== undefined && insertInternalLink(currentEditor, item, currentInternalLinkSession)) {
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

          const items = filterSlashItems(query).filter(item => askAgentRef.current !== null || item.id !== 'ask-ai');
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
              const result = runSlashCommand(
                currentEditor,
                item.id,
                currentSlashSession,
                requestAsset,
                session => {
                  void openHtml({ slash: session });
                },
                askAgentRef.current ? requestAiFromSlash : undefined,
              );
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
        pendingCompositionTriggerRef.current = false;
        if (
          (event.key === '/' || event.key === '／' || event.key === '、') &&
          canStartSlash(currentEditor, event.key)
        ) {
          event.preventDefault();
          const from = currentEditor.state.selection.from;
          currentEditor.commands.insertContent(event.key);
          updateSelectedIndex(0);
          updateSlashSession({ from, to: currentEditor.state.selection.from });
          return true;
        }
        if ((event.key === '[' || event.key === '【') && canStartInternalLink(currentEditor, event.key)) {
          event.preventDefault();
          const from = currentEditor.state.selection.from - 1;
          currentEditor.commands.insertContent(event.key);
          updateInternalLinkSelectedIndex(0);
          updateInternalLinkSession({ from, to: currentEditor.state.selection.from });
          return true;
        }
        return false;
      },
      handleDOMEvents: {
        keydown: (_view, event) => isImeComposing(event) || composingRef.current,
        compositionstart: () => {
          composingRef.current = true;
          pendingCompositionTriggerRef.current = false;
          onCompositionChangeRef.current?.(true);
          return false;
        },
        compositionend: (_view, event) => {
          composingRef.current = false;
          onCompositionChangeRef.current?.(false);
          const currentEditor = editorRef.current;
          const currentSlashSession = slashSessionRef.current;
          if (
            currentEditor !== null &&
            currentSlashSession !== null &&
            slashQuery(currentEditor, currentSlashSession) !== null
          ) {
            updateSlashSession({ ...currentSlashSession });
            updateSelectedIndex(0);
          } else if (currentSlashSession !== null) {
            updateSlashSession(null);
            updateSelectedIndex(0);
          }
          const currentInternalLinkSession = internalLinkSessionRef.current;
          if (
            currentEditor !== null &&
            currentInternalLinkSession !== null &&
            internalLinkQuery(currentEditor, currentInternalLinkSession) !== null
          ) {
            updateInternalLinkSession({ ...currentInternalLinkSession });
            updateInternalLinkSelectedIndex(0);
          } else if (currentInternalLinkSession !== null) {
            updateInternalLinkSession(null);
            updateInternalLinkSelectedIndex(0);
          }
          if (
            currentEditor !== null &&
            slashSessionRef.current === null &&
            internalLinkSessionRef.current === null &&
            /[／/、【[]/.test(event.data ?? '')
          ) {
            const detected = detectComposedMenuTrigger(currentEditor);
            if (detected?.kind === 'slash') {
              updateSelectedIndex(0);
              updateSlashSession(detected.session);
            } else if (detected?.kind === 'internalLink') {
              updateInternalLinkSelectedIndex(0);
              updateInternalLinkSession(detected.session);
            } else {
              pendingCompositionTriggerRef.current = true;
            }
          }
          return false;
        },
        blur: () => {
          pendingCompositionTriggerRef.current = false;
          updateSlashSession(null);
          updateSelectedIndex(0);
          updateInternalLinkSession(null);
          updateInternalLinkSelectedIndex(0);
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
      if (htmlSessionRef.current)
        for (const current of [transaction, ...appendedTransactions])
          mapHtmlInsertionTarget(htmlSessionRef.current.target, current);
      const documentChanged =
        transaction.docChanged || appendedTransactions.some(appendedTransaction => appendedTransaction.docChanged);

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
          documentChanged ||
          mappedSlashSession.from !== currentSlashSession.from ||
          mappedSlashSession.to !== currentSlashSession.to
        ) {
          updateSlashSession(mappedSlashSession);
          updateSelectedIndex(0);
        }
      }

      const currentInternalLinkSession = internalLinkSessionRef.current;
      if (currentInternalLinkSession !== null) {
        const mappedInternalLinkSession = [transaction, ...appendedTransactions].reduce<InternalLinkSession>(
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
          documentChanged ||
          mappedInternalLinkSession.from !== currentInternalLinkSession.from ||
          mappedInternalLinkSession.to !== currentInternalLinkSession.to
        ) {
          updateInternalLinkSession(mappedInternalLinkSession);
          updateInternalLinkSelectedIndex(0);
        }
      }
      if (
        pendingCompositionTriggerRef.current &&
        !composingRef.current &&
        documentChanged &&
        slashSessionRef.current === null &&
        internalLinkSessionRef.current === null
      ) {
        pendingCompositionTriggerRef.current = false;
        const detected = detectComposedMenuTrigger(updatedEditor);
        if (detected?.kind === 'slash') {
          updateSelectedIndex(0);
          updateSlashSession(detected.session);
        } else if (detected?.kind === 'internalLink') {
          updateInternalLinkSelectedIndex(0);
          updateInternalLinkSession(detected.session);
        }
      }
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
    const unsubscribe = authSession.subscribe(event => {
      if (event !== 'signed-out') return;
      htmlReadGeneration.current += 1;
      htmlSessionRef.current = null;
      setHtmlSession(null);
    });
    return () => {
      htmlReadGeneration.current += 1;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (htmlSessionRef.current && (htmlSessionRef.current.owner !== owner || !editable)) {
      htmlSessionRef.current = null;
      setHtmlSession(null);
    }
    htmlReadGeneration.current += 1;
  }, [owner, editable]);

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
      updateSlashSession(null);
      updateSelectedIndex(0);
      updateInternalLinkSession(null);
      updateInternalLinkSelectedIndex(0);
    }
    if (retainedRange) {
      requestAnimationFrame(() => {
        if (!retainedRange.commonAncestorContainer.isConnected) return;
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(retainedRange);
      });
    }
  }, [editable, editor]);

  useEffect(() => {
    // The session echoes the exact snapshot we emitted. Its immutable document
    // is already current; rebuilding it would repeat whole-document work.
    if (localEchoRef.current?.content === content && localEchoRef.current.node === editor.state.doc) return;
    const normalizedContent = normalizeDocument(content);
    // Parsed JSON may reorder text/marks keys or omit default attributes. Compare
    // ProseMirror content so a local echo cannot replace the document and map undo away.
    if (!editor.state.doc.eq(editor.schema.nodeFromJSON(normalizedContent))) {
      updateSlashSession(null);
      updateSelectedIndex(0);
      updateInternalLinkSession(null);
      updateInternalLinkSelectedIndex(0);
      editor.chain().setContent(normalizedContent, { emitUpdate: false }).setMeta('addToHistory', false).run();
    }
    if (normalizedContent !== content && lastNormalizationNotificationRef.current !== normalizedContent) {
      lastNormalizationNotificationRef.current = normalizedContent;
      onChangeRef.current(parseEditorDocument(editor.getJSON()));
    }
  }, [content, editor]);

  useEffect(() => {
    const storage = (editor.storage as unknown as Record<string, BlockTargetStorage>)[BlockTarget.name]!;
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

  const currentSlashQuery = slashSession === null ? null : slashQuery(editor, slashSession);
  const hasAskAgent = askAgent !== null;
  const filteredItems = useMemo(
    () => filterSlashItems(currentSlashQuery ?? '').filter(item => hasAskAgent || item.id !== 'ask-ai'),
    [currentSlashQuery, hasAskAgent],
  );
  const safeSelectedIndex = filteredItems.length === 0 ? 0 : Math.min(selectedIndex, filteredItems.length - 1);
  const slashMenuOpen = editable && slashSession !== null && currentSlashQuery !== null;
  const currentInternalLinkQuery = internalLinkSession === null ? null : internalLinkQuery(editor, internalLinkSession);
  const filteredInternalLinkItems = useMemo(
    () => filterInternalLinkItems(internalLinkItems, currentInternalLinkQuery ?? ''),
    [currentInternalLinkQuery, internalLinkItems],
  );
  const safeInternalLinkSelectedIndex =
    filteredInternalLinkItems.length === 0
      ? 0
      : Math.min(internalLinkSelectedIndex, filteredInternalLinkItems.length - 1);
  const internalLinkMenuOpen = editable && internalLinkSession !== null && currentInternalLinkQuery !== null;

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

    editorElement.setAttribute('aria-controls', internalLinkMenuOpen ? 'internal-link-menu' : 'slash-menu');
    if (selectedInternalLinkItem !== undefined) {
      editorElement.setAttribute('aria-activedescendant', `internal-link-item-${selectedInternalLinkItem.documentId}`);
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

  const openFind = useCallback(() => {
    if (editor?.isEditable && !editor.isDestroyed && !isComposing()) setFindOpen(true);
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
      const inPanel = document.activeElement?.closest('[data-find-replace]');
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'f' &&
        (editor.view.hasFocus() || editor.view.dom.parentElement?.contains(inPanel ?? null))
      ) {
        event.preventDefault();
        openFind();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [editor, isComposing, openFind]);

  const selectSlashItem = (item: SlashItem, trigger?: HTMLElement) => {
    const session = slashSessionRef.current;
    if (session === null || composingRef.current || !editor.isEditable) {
      return;
    }
    if (
      runSlashCommand(
        editor,
        item.id,
        session,
        requestAsset,
        captured => {
          void openHtml({ slash: captured, ...(trigger ? { trigger } : {}) });
        },
        askAgentRef.current ? requestAiFromSlash : undefined,
      )
    ) {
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
    <EditorEditabilityProvider value={editable}>
      <div className="document-editor relative min-h-64" data-editable={editable}>
        {editable ? (
          <>
            <input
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
                if (file !== undefined) uploadFile(file, 'image');
              }}
            />
            <input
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
                if (file !== undefined) uploadFile(file, 'attachment');
              }}
            />
          </>
        ) : null}
        {findOpen && editable ? (
          <FindReplacePanel editor={editor} isComposing={isComposing} onClose={() => setFindOpen(false)} />
        ) : null}
        <DiagramServicesProvider value={diagramServices}>
          <ImageReplacementServicesProvider value={diagramServices}>
            <HtmlServicesProvider value={htmlServices}>
              <EditorContent editor={editor} />
            </HtmlServicesProvider>
          </ImageReplacementServicesProvider>
        </DiagramServicesProvider>
        {htmlInputError ? (
          <p role="alert" className="text-sm text-danger">
            {htmlInputError}
          </p>
        ) : null}
        {htmlSession && htmlSession.owner === owner && editable ? (
          <HtmlDialog
            draftKey={`html:${owner}:insert`}
            assetApi={assetApi ?? defaultAssetApi}
            {...(htmlSession.initial ? { initial: htmlSession.initial } : {})}
            onPending={pending => onMediaPending('__html-insertion', pending)}
            onClose={() => {
              htmlSessionRef.current = null;
              setHtmlSession(null);
            }}
            onSubmit={attrs => {
              if (
                htmlSessionRef.current !== htmlSession ||
                ownerRef.current.owner !== htmlSession.owner ||
                !ownerRef.current.editable ||
                !htmlSession.sessionCurrent()
              )
                throw new Error('插入位置已失效，编辑会话已改变；HTML 草稿已保留。');
              insertHtmlAtTarget(editor, htmlSession.target, attrs);
            }}
          />
        ) : null}
        <PagePreview editor={editor} {...(onOpenInternalLink ? { onOpenDocument: onOpenInternalLink } : {})} />
        {editable ? <LinkHoverCard editor={editor} isComposing={isComposing} /> : null}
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
