import {
  BlockTarget,
  type BlockTargetStorage,
  ContentValidationError,
  CURRENT_CONTENT_SCHEMA_VERSION,
  createEditorExtensions,
  documentLinkTarget,
  type EditorDocument,
  parseEditorDocument,
  repairMissingBlockIds,
} from '@dontskb/editor';
import { revealDetails } from '@dontskb/editor/browser/reveal-details';
import { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import { AgentAnswerBridge } from './agent-answer';
import { createNativeAssets } from './asset-node-view';
import { createAssetPreview } from './asset-preview';
import { bindBlockToolbar } from './block-toolbar';
import { NativeCodeBlock } from './code-block';
import { createCommandMenu } from './command-menu';
import { DiagramBridge } from './diagram-block';
import { type HostMessage, registerEditorMessageHandler } from './editor-messages';
import { bindFindReplace } from './find-replace';
import { HtmlEmbedBridge } from './html-embed-bridge';
import { ImagePasteBridge } from './image-paste';
import { bindInternalReferencePreview } from './internal-reference-preview';
import { bindLinkCard, externalEditorLink } from './link-card';
import { bindSelectionToolbar } from './selection-toolbar';
import { bindTableToolbar } from './table-toolbar';
import { createTitleField } from './title-field';

const element = document.getElementById('editor');
const titleElement = document.getElementById('doc-title');
const bodyElement = document.getElementById('editor-body');
if (!element || !(titleElement instanceof HTMLTextAreaElement) || !bodyElement) {
  throw new Error('Editor host is missing.');
}

let editor: Editor | undefined;
let session: string | undefined;
let sequence = 0;
let bodyComposing = false;
let isComposing = false;
let readOnly = false;
let agentEnabled = false;
let blockLinksEnabled = false;
let documentLinksEnabled = false;
let appOrigin: string | undefined;
let referencePreviewEnabled = false;
let blockHighlight: ReturnType<typeof setTimeout> | undefined;
let pendingUpdate: ReturnType<typeof setTimeout> | undefined;
let baselineDoc: ProseMirrorNode | undefined;
let lastPublishedDoc: ProseMirrorNode | undefined;
let hasPublishedEdit = false;

function emit(type: string, fields: Record<string, unknown> = {}): void {
  window.webkit?.messageHandlers.editor?.postMessage(JSON.stringify({ version: 1, type, session, ...fields }));
}

const assetPreview = createAssetPreview(emit);
const agentAnswer = new AgentAnswerBridge();
const htmlBridge = new HtmlEmbedBridge(emit, () => isComposing);
const NativeHtml = htmlBridge.nodeExtension();
const imagePaste = new ImagePasteBridge(
  emit,
  () => session,
  () => isComposing,
);
const format = document.getElementById('format');
const blockToolbar = bindBlockToolbar(
  () => editor,
  () => isComposing,
  () => agentEnabled,
  askAgent,
  blockId => emit('askAgentDiagram', { blockId }),
  () => blockLinksEnabled,
  blockId => emit('copyBlockLink', { blockId }),
);
const findReplace = bindFindReplace(
  () => editor,
  () => isComposing,
);
const tableToolbar = bindTableToolbar(
  () => editor,
  () => isComposing,
);
const selectionToolbar = bindSelectionToolbar(
  () => editor,
  () => isComposing,
  () => agentEnabled,
  askAgent,
);
const linkCard = bindLinkCard(
  () => editor,
  () => isComposing,
  openDocumentOrExternalLink,
  href => documentLinksEnabled && !!documentLinkTarget(href, appOrigin),
);
const referencePreview = bindInternalReferencePreview(
  element,
  () => referencePreviewEnabled && !!editor?.isEditable && !isComposing && !editor.view.composing,
  emit,
);
const nativeAssets = createNativeAssets(assetPreview.renderImage, emit, imagePaste);
const diagramBridge = new DiagramBridge(emit, assetPreview.renderImage);
const NativeDiagram = diagramBridge.extension();

const commandMenu = createCommandMenu({
  rootElement: element,
  getEditor: () => editor,
  isComposing: () => isComposing,
  isAgentEnabled: () => agentEnabled,
  emit,
  onPickAsset: (currentEditor, kind, slash) => imagePaste.startPicker(currentEditor, kind, slash),
  onOpenHtml: (currentEditor, slash) => htmlBridge.open(currentEditor, { slash }),
  onAskAgent: askAgent,
});

const titleField = createTitleField({
  titleInput: titleElement,
  rootElement: element,
  bodyElement,
  getEditor: () => editor,
  isComposing: () => isComposing,
  isReadOnly: () => readOnly,
  isMenuOpen: () => commandMenu.isOpen(),
  onComposingChange: syncComposing,
  onFocus: () => {
    commandMenu.close();
    linkCard.close();
    referencePreview.close();
  },
  onTitleChanged: title => emit('titleChanged', { title }),
  focusBodyStart,
});

function openDocumentOrExternalLink(value: string): void {
  const local = documentLinksEnabled && documentLinkTarget(value, appOrigin);
  if (local) {
    emit('openInternalLink', { documentId: local.documentId, blockId: local.block ?? null });
    return;
  }
  const href = externalEditorLink(value);
  if (href) emit('openLink', { href });
}

function askAgent(text: string, from: number, to: number, prompt?: string, allowEmpty = false): void {
  const hasText = Boolean(text.trim());
  if (!agentEnabled || !editor?.isEditable || isComposing || editor.view.composing || (!hasText && !allowEmpty)) return;
  if (text.length > 18000) {
    emit('agentExcerptTooLong');
    return;
  }
  const excerptId = hasText ? agentAnswer.remember(editor, from, to) : undefined;
  emit('askAgent', { text, excerptId, prompt, autoSend: hasText && prompt !== undefined });
}

function parseOpenDocument(raw: unknown): EditorDocument {
  try {
    return parseEditorDocument(raw);
  } catch (error) {
    if (
      error instanceof ContentValidationError &&
      error.issues.length > 0 &&
      error.issues.every(issue => issue.code === 'missing_block_id')
    ) {
      return parseEditorDocument(repairMissingBlockIds(raw as EditorDocument));
    }
    throw error;
  }
}

function isDirty(): boolean {
  const documentDirty = Boolean(editor && baselineDoc && !editor.state.doc.eq(baselineDoc));
  return documentDirty || titleField.isDirty();
}

function publishDocument(): void {
  if (!editor || isComposing) return;
  clearTimeout(pendingUpdate);
  pendingUpdate = undefined;
  const currentDoc = editor.state.doc;
  if (lastPublishedDoc && currentDoc.eq(lastPublishedDoc)) return;
  if (!hasPublishedEdit && baselineDoc && currentDoc.eq(baselineDoc)) return;
  lastPublishedDoc = currentDoc;
  hasPublishedEdit = true;
  emit('changed', { content: editor.getJSON(), sequence: ++sequence });
}

function scheduleDocument(): void {
  if (!editor || isComposing) return;
  const currentDoc = editor.state.doc;
  if (lastPublishedDoc && currentDoc.eq(lastPublishedDoc)) return;
  if (!hasPublishedEdit && baselineDoc && currentDoc.eq(baselineDoc)) return;
  clearTimeout(pendingUpdate);
  pendingUpdate = setTimeout(publishDocument, 45);
}

function syncComposing(): void {
  const next = bodyComposing || titleField.isComposing();
  if (next === isComposing) return;
  isComposing = next;
  emit('composing', { active: next });
}

function focusBodyStart(): boolean {
  if (!editor?.isEditable || isComposing || editor.view.composing) {
    return false;
  }
  const startSelection = Selection.atStart(editor.state.doc);
  if (!editor.state.selection.eq(startSelection)) {
    editor.view.dispatch(editor.state.tr.setSelection(startSelection).scrollIntoView());
  }
  editor.view.focus();
  return document.activeElement === editor.view.dom;
}

bodyElement.addEventListener('compositionstart', () => {
  bodyComposing = true;
  linkCard.close();
  referencePreview.close();
  syncComposing();
});
bodyElement.addEventListener('compositionend', () => {
  const currentSession = session;
  // Let ProseMirror process the final input before exposing this snapshot.
  setTimeout(() => {
    if (session !== currentSession) return;
    bodyComposing = false;
    syncComposing();
    scheduleDocument();
    commandMenu.update();
  });
});

element.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    emit('save');
  }
});
element.addEventListener('click', event => {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!(link instanceof HTMLAnchorElement)) return;
  event.preventDefault();
  const attachment = link.getAttribute('data-asset-id');
  if (attachment && link.hasAttribute('download')) {
    emit('assetDownload', { assetId: attachment, filename: link.getAttribute('download') ?? link.textContent });
    return;
  }
  const internal = link.getAttribute('data-target-document-id');
  const openDirectly = editor?.isEditable === false || event.metaKey || event.ctrlKey;
  if (internal) {
    if (editor && !isComposing && !editor.view.composing && event.button === 0 && !event.shiftKey) {
      referencePreview.open(link, event.altKey);
    }
    return;
  }
  if (openDirectly) {
    linkCard.close();
    openDocumentOrExternalLink(link.getAttribute('href') ?? '');
  } else {
    linkCard.show(link, event);
  }
});

window.addEventListener('resize', () => {
  titleField.resize();
  commandMenu.place();
});

format?.addEventListener('mousedown', event => event.preventDefault());
format?.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!editor?.isEditable || !button) return;
  switch (button.dataset.action) {
    case 'bold':
      editor.chain().focus().toggleBold().run();
      break;
    case 'italic':
      editor.chain().focus().toggleItalic().run();
      break;
    case 'list':
      editor.chain().focus().toggleBulletList().run();
      break;
    case 'task':
      editor.chain().focus().toggleTaskList().run();
      break;
    case 'table':
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
      break;
    case 'image':
      imagePaste.startPicker(editor, 'image');
      break;
    case 'asset':
      imagePaste.startPicker(editor, 'attachment');
      break;
    case 'find':
      findReplace.open();
      break;
  }
});

function revealBlock(current: Editor, blockId: string, highlight: boolean) {
  const target = current.view.dom.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(blockId)}"]`);
  if (!highlight) {
    if (target) {
      revealDetails(target);
      target.scrollIntoView({ block: 'start' });
    }
    return;
  }

  const storage = (current.storage as unknown as Record<string, BlockTargetStorage>)[BlockTarget.name];
  const clear = () => {
    if (storage.targetBlockId === null || current.isDestroyed) return;
    storage.targetBlockId = null;
    current.commands.updateDecorations(BlockTarget.name);
  };
  clearTimeout(blockHighlight);
  clear();
  if (!target) {
    emit('blockTargetMissing', { blockId });
    return;
  }
  revealDetails(target);
  void target.offsetWidth;
  storage.targetBlockId = blockId;
  current.commands.updateDecorations(BlockTarget.name);
  target.scrollIntoView({ block: /^H[1-6]$/.test(target.tagName) ? 'start' : 'center' });
  blockHighlight = setTimeout(clear, 1600);
}

function closeTransientOverlays(): void {
  commandMenu.close();
  findReplace.close();
  blockToolbar.close();
  selectionToolbar.close();
  linkCard.close();
  referencePreview.close();
}

function openDocument(message: HostMessage): void {
  try {
    const content = parseOpenDocument(message.content);
    clearTimeout(pendingUpdate);
    pendingUpdate = undefined;
    clearTimeout(blockHighlight);
    closeTransientOverlays();
    commandMenu.reset();
    diagramBridge.reset();
    htmlBridge.reset();
    editor?.destroy();
    editor = undefined;
    imagePaste.reset();
    agentAnswer.reset();
    assetPreview.reset();
    const openedSession = message.session;
    session = openedSession;
    htmlBridge.inline.setEnabled(message.inlineHtmlEnabled !== false);
    imagePaste.setScope(message.workspaceId, message.origin);
    sequence = 0;
    baselineDoc = undefined;
    lastPublishedDoc = undefined;
    hasPublishedEdit = false;
    bodyComposing = false;
    isComposing = false;
    readOnly = !!message.readOnly;
    const showTitle = typeof message.showTitle === 'boolean' ? message.showTitle : !readOnly;
    titleField.reset(typeof message.title === 'string' ? message.title : '', showTitle);
    agentEnabled = message.agentEnabled === true && !readOnly;
    documentLinksEnabled = message.documentLinksEnabled === true;
    appOrigin = message.origin;
    blockLinksEnabled = message.blockLinksEnabled === true && !readOnly;
    referencePreviewEnabled = message.referencePreviewEnabled === true && !readOnly;
    editor = new Editor({
      element: bodyElement,
      content,
      extensions: [
        ...createEditorExtensions({ diagram: NativeDiagram, codeBlock: NativeCodeBlock }).map(extension =>
          extension.name === 'assetImage'
            ? nativeAssets.image
            : extension.name === 'attachment'
              ? nativeAssets.attachment
              : extension.name === 'htmlEmbed'
                ? NativeHtml
                : extension,
        ),
        tableToolbar.extension,
        BlockTarget,
        selectionToolbar.extension,
        imagePaste.extension(),
        htmlBridge.dropExtension(),
      ],
      editable: !readOnly,
      onUpdate: ({ transaction, appendedTransactions }) => {
        const docChanged = transaction.docChanged || appendedTransactions.some(tr => tr.docChanged);
        if (docChanged) scheduleDocument();
        commandMenu.update();
      },
      onSelectionUpdate: () => commandMenu.update(),
      onTransaction: ({ transaction }) => {
        agentAnswer.map(transaction);
        htmlBridge.map(transaction);
        findReplace.refresh();
        tableToolbar.refresh();
        selectionToolbar.refresh(transaction);
        linkCard.refresh(transaction);
        referencePreview.refresh();
      },
    });
    baselineDoc = editor.state.doc;
    lastPublishedDoc = editor.state.doc;
    titleField.syncEditability();
    titleField.resize();
    if (format) format.hidden = readOnly;
    let finished = false;
    const finishOpen = () => {
      if (finished || session !== openedSession || !editor) return;
      finished = true;
      baselineDoc = editor.state.doc;
      lastPublishedDoc = editor.state.doc;
      titleField.syncBaseline();
      hasPublishedEdit = false;
      emit('opened', {
        content: editor.getJSON(),
        title: titleField.value(),
      });
    };
    if (editor.isInitialized) {
      finishOpen();
    } else {
      editor.on('create', finishOpen);
    }
  } catch {
    clearTimeout(pendingUpdate);
    pendingUpdate = undefined;
    editor?.destroy();
    editor = undefined;
    baselineDoc = undefined;
    lastPublishedDoc = undefined;
    hasPublishedEdit = false;
    session = message.session;
    titleField.hide();
    emit('error', { message: '无法加载这篇文章的正文。' });
  }
}

registerEditorMessageHandler({
  getEditor: () => editor,
  getSession: () => session,
  isComposing: () => isComposing,
  isReadOnly: () => readOnly,
  isAgentEnabled: () => agentEnabled,
  setAppOrigin: origin => {
    appOrigin = origin;
  },
  openDocument,
  focusBodyStart,
  publishDocument,
  isDirty,
  revealBlock,
  syncEditableState(currentEditor, editable) {
    currentEditor.setEditable(editable, false);
    titleField.syncEditability();
    nativeAssets.syncEditability();
  },
  openFindReplace: () => findReplace.open(),
  receivePreview: (requestId, title, excerpt) => referencePreview.receive(requestId, title, excerpt),
  closePreview: () => referencePreview.close(),
  closeTransientOverlays,
  emit,
  titleField,
  commandMenu,
  htmlBridge,
  diagramBridge,
  imagePaste,
  agentAnswer,
  assetPreview,
});

emit('ready', { schema: CURRENT_CONTENT_SCHEMA_VERSION });
