import {
  BlockTarget,
  type BlockTargetStorage,
  ContentValidationError,
  CURRENT_CONTENT_SCHEMA_VERSION,
  createBlockId,
  createEditorExtensions,
  type EditorDocument,
  parseEditorDocument,
  repairMissingBlockIds,
} from '@dontskb/editor';
import { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import { filterSlashItems, type SlashItem } from '../../web/src/features/editor/menus/slash-items';
import { revealDetails } from '../../web/src/features/editor/reveal-details';
import { EDITOR_AI_INTENTS, type EditorAiIntent } from '../../web/src/features/editor/selection/editor-ai-intents';
import { isImeComposing } from '../../web/src/ui/ime';
import { AgentAnswerBridge, type AgentInsertMode } from './agent-answer';
import { createNativeAssets } from './asset-node-view';
import { bindBlockToolbar } from './block-toolbar';
import { NativeCodeBlock } from './code-block';
import { DiagramBridge } from './diagram-block';
import { bindFindReplace } from './find-replace';
import { HtmlEmbedBridge } from './html-embed-bridge';
import { ImagePasteBridge } from './image-paste';
import { bindInternalReferencePreview } from './internal-reference-preview';
import { bindLinkCard, externalEditorLink } from './link-card';
import { bindSelectionToolbar } from './selection-toolbar';
import { bindTableToolbar } from './table-toolbar';

interface Message {
  type: string;
  session?: string;
  requestId?: number;
  content?: unknown;
  attributes?: unknown;
  readOnly?: boolean;
  agentEnabled?: boolean;
  blockLinksEnabled?: boolean;
  referencePreviewEnabled?: boolean;
  highlight?: boolean;
  excerptId?: number;
  markdown?: string;
  message?: string;
  mode?: AgentInsertMode;
  freeze?: boolean;
  theme?: 'light' | 'dark';
  serif?: boolean;
  wide?: boolean;
  bytes?: string;
  assetId?: string;
  blockId?: string;
  sourceAssetId?: string | null;
  previewAssetId?: string | null;
  filename?: string;
  mimeType?: string;
  size?: number;
  image?: boolean;
  workspaceId?: string;
  origin?: string;
  items?: unknown;
  title?: string;
  showTitle?: boolean;
  excerpt?: string;
}

declare global {
  interface Window {
    dontskbReceive: (message: Message) => boolean | void;
    webkit?: { messageHandlers: { editor?: { postMessage: (message: string) => void } } };
  }
}

const element = document.getElementById('editor');
const titleElement = document.getElementById('doc-title');
const bodyElement = document.getElementById('editor-body');
if (!element || !(titleElement instanceof HTMLTextAreaElement) || !bodyElement) {
  throw new Error('Editor host is missing.');
}
const titleInput: HTMLTextAreaElement = titleElement;

let editor: Editor | undefined;
let session: string | undefined;
let sequence = 0;
let bodyComposing = false;
let titleComposing = false;
let isComposing = false;
let readOnly = false;
let agentEnabled = false;
let blockLinksEnabled = false;
let referencePreviewEnabled = false;
let blockHighlight: ReturnType<typeof setTimeout> | undefined;
let pendingUpdate: ReturnType<typeof setTimeout> | undefined;
let baselineDoc: ProseMirrorNode | undefined;
let baselineTitle = '';
let lastPublishedDoc: ProseMirrorNode | undefined;
let hasPublishedEdit = false;
let lastEmittedTitle = '';
let assetRequest = 0;
const TITLE_LINE_BREAKS = /[\r\n]+/g;
const assetReceivers = new Map<number, (bytes?: string) => void>();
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
  href => emit('openLink', { href }),
);
const referencePreview = bindInternalReferencePreview(
  element,
  () => referencePreviewEnabled && !!editor?.isEditable && !isComposing && !editor.view.composing,
  emit,
);

function emit(type: string, fields: Record<string, unknown> = {}): void {
  window.webkit?.messageHandlers.editor?.postMessage(JSON.stringify({ version: 1, type, session, ...fields }));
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

function isDocumentDirty(): boolean {
  return Boolean(editor && baselineDoc && !editor.state.doc.eq(baselineDoc));
}

function isDirty(): boolean {
  return isDocumentDirty() || titleInput.value !== baselineTitle;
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
  const content = editor.getJSON();
  emit('changed', { content, sequence: ++sequence });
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
  const next = bodyComposing || titleComposing;
  if (next === isComposing) return;
  isComposing = next;
  emit('composing', { active: next });
}

function normalizeTitleValue(value: string): string {
  return value.replace(TITLE_LINE_BREAKS, ' ');
}

function resizeTitle(): void {
  if (titleInput.hidden) return;
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  titleInput.style.height = 'auto';
  if (titleInput.scrollHeight > 0) {
    titleInput.style.height = `${titleInput.scrollHeight}px`;
  }
  if (window.scrollX !== scrollX || window.scrollY !== scrollY) {
    window.scrollTo(scrollX, scrollY);
  }
}

function normalizeTitleInput(): void {
  if (titleComposing) return;
  const raw = titleInput.value;
  if (!/[\r\n]/.test(raw)) return;
  const start = titleInput.selectionStart ?? raw.length;
  const end = titleInput.selectionEnd ?? raw.length;
  const direction = titleInput.selectionDirection ?? 'none';
  const next = normalizeTitleValue(raw);
  const nextStart = normalizeTitleValue(raw.slice(0, start)).length;
  const nextEnd = normalizeTitleValue(raw.slice(0, end)).length;
  titleInput.value = next;
  titleInput.setSelectionRange(nextStart, nextEnd, direction);
}

function emitTitleIfChanged(): void {
  if (titleComposing || titleInput.readOnly || !editor?.isEditable) return;
  const next = titleInput.value;
  if (next === lastEmittedTitle) return;
  lastEmittedTitle = next;
  emit('titleChanged', { title: next });
}

function syncTitleEditability(): void {
  const locked = readOnly || !editor?.isEditable;
  titleInput.readOnly = locked;
  titleInput.setAttribute('aria-readonly', String(locked));
}

function focusTitleField(position: 'start' | 'end' = 'end'): boolean {
  if (!editor?.isEditable || isComposing || editor.view.composing || titleInput.hidden || titleInput.readOnly) {
    return false;
  }
  titleInput.focus({ preventScroll: true });
  const offset = position === 'start' ? 0 : titleInput.value.length;
  titleInput.setSelectionRange(offset, offset);
  return document.activeElement === titleInput;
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
    updateMenu();
  });
});

titleInput.addEventListener('compositionstart', () => {
  titleComposing = true;
  linkCard.close();
  referencePreview.close();
  syncComposing();
});
titleInput.addEventListener('compositionend', () => {
  titleComposing = false;
  normalizeTitleInput();
  resizeTitle();
  syncComposing();
  emitTitleIfChanged();
});
titleInput.addEventListener('focus', () => {
  closeMenu();
  linkCard.close();
  referencePreview.close();
});
titleInput.addEventListener('paste', event => {
  if (titleInput.readOnly || titleComposing) return;
  const text = event.clipboardData?.getData('text/plain');
  if (typeof text !== 'string' || !/[\r\n]/.test(text)) return;
  event.preventDefault();
  const normalized = normalizeTitleValue(text);
  const start = titleInput.selectionStart ?? titleInput.value.length;
  const end = titleInput.selectionEnd ?? titleInput.value.length;
  titleInput.setRangeText(normalized, start, end, 'end');
  resizeTitle();
  emitTitleIfChanged();
});
titleInput.addEventListener('input', () => {
  if (titleInput.readOnly) return;
  if (!titleComposing) normalizeTitleInput();
  resizeTitle();
  emitTitleIfChanged();
});
titleInput.addEventListener('keydown', event => {
  if (titleComposing || isImeComposing(event)) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      focusBodyStart();
    }
    return;
  }
  if (
    event.key === 'ArrowDown' &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    titleInput.selectionStart === titleInput.value.length &&
    titleInput.selectionEnd === titleInput.value.length
  ) {
    event.preventDefault();
    focusBodyStart();
  }
});

bodyElement.addEventListener(
  'keydown',
  event => {
    if (
      event.defaultPrevented ||
      event.key !== 'ArrowUp' ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      !editor?.isEditable ||
      isComposing ||
      editor.view.composing ||
      isImeComposing(event) ||
      titleInput.hidden ||
      titleInput.readOnly ||
      (menuState && !menu.hidden)
    ) {
      return;
    }
    if (
      !(event.target instanceof Node) ||
      !editor.view.dom.contains(event.target) ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement
    ) {
      return;
    }
    const { selection, doc } = editor.state;
    const docStart = Selection.atStart(doc);
    const atVeryStart =
      (selection.empty && selection.from === docStart.from) ||
      (selection.from === 0 && docStart.from === 0 && selection.to === docStart.to);
    if (!atVeryStart) return;
    event.preventDefault();
    focusTitleField('end');
  },
  true,
);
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
    const href = externalEditorLink(link.getAttribute('href') ?? '');
    if (href) emit('openLink', { href });
  } else {
    linkCard.show(link, event);
  }
});

type MenuState = { kind: 'slash' | 'link'; from: number; to: number; query: string };
type LinkItem = { documentId: string; label: string };
let menuState: MenuState | undefined;
let selectedIndex = 0;
let linkResults: LinkItem[] = [];
let linkRequest = 0;
let lastLinkQuery: string | undefined;
let suppressedMenu: string | undefined;
const menu = document.createElement('div');
menu.id = 'command-menu';
menu.hidden = true;
menu.setAttribute('role', 'listbox');
document.body.append(menu);

function closeMenu(): void {
  menu.hidden = true;
  menuState = undefined;
  linkResults = [];
  lastLinkQuery = undefined;
}

function menuAtCursor(): MenuState | undefined {
  if (!editor?.isEditable || isComposing || editor.view.composing) return undefined;
  const { selection } = editor.state;
  const { $from } = selection;
  if (!selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return undefined;
  const before = $from.parent.textBetween(0, $from.parentOffset, '', '\ufffc');
  const link = /(?:\[\[|【【)([^\[\]【】\n]{0,80})$/.exec(before);
  if (link) return { kind: 'link', from: selection.from - link[0].length, to: selection.from, query: link[1] };
  const slash = /(?:^|\s)([\/／]([^\s\/／]{0,40})|、([^\s]{0,40}))$/.exec(before);
  if (!slash || (slash[1].startsWith('、') && slash.index !== 0)) return undefined;
  return {
    kind: 'slash',
    from: selection.from - slash[1].length,
    to: selection.from,
    query: slash[2] ?? slash[3] ?? '',
  };
}

function currentSlashItems(state: MenuState): SlashItem[] {
  return filterSlashItems(state.query).filter(item => agentEnabled || item.id !== 'ask-ai');
}

function updateMenu(): void {
  const next = menuAtCursor();
  if (!next) {
    closeMenu();
    suppressedMenu = undefined;
    return;
  }
  const identity = `${next.kind}:${next.from}:${next.to}:${next.query}`;
  if (identity === suppressedMenu) return;
  const changed =
    !menuState || menuState.kind !== next.kind || menuState.from !== next.from || menuState.query !== next.query;
  menuState = next;
  if (changed) selectedIndex = 0;
  if (next.kind === 'link' && lastLinkQuery !== next.query) {
    linkResults = [];
    lastLinkQuery = next.query;
    const requestId = ++linkRequest;
    emit('searchDocuments', { requestId, query: next.query });
  }
  renderMenu();
}

function renderMenu(): void {
  const state = menuState;
  if (!state || !editor) return;
  const options = state.kind === 'slash' ? currentSlashItems(state) : linkResults;
  selectedIndex = Math.max(0, Math.min(selectedIndex, options.length - 1));
  menu.replaceChildren();
  const heading = document.createElement('div');
  heading.className = 'command-heading';
  heading.textContent = state.kind === 'slash' ? '插入区块' : '链接到页面';
  menu.append(heading);
  if (options.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'command-empty';
    empty.textContent = state.kind === 'link' ? '搜索页面…' : '没有匹配的区块';
    menu.append(empty);
  }
  options.forEach((option, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', String(index === selectedIndex));
    const title = document.createElement('span');
    title.className = 'command-label';
    title.textContent = option.label;
    button.append(title);
    if ('description' in option) {
      const description = document.createElement('span');
      description.className = 'command-description';
      description.textContent = option.description;
      button.append(description);
    }
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => chooseMenu(index));
    menu.append(button);
    if ('id' in option && option.id === 'ask-ai') {
      const intents = document.createElement('div');
      intents.className = 'command-ai-intents';
      intents.setAttribute('role', 'group');
      intents.setAttribute('aria-label', '快捷 AI 意图');
      for (const intent of EDITOR_AI_INTENTS) {
        const preset = document.createElement('button');
        preset.type = 'button';
        preset.textContent = intent.label;
        preset.addEventListener('mousedown', event => event.preventDefault());
        preset.addEventListener('click', () => chooseMenu(index, intent));
        intents.append(preset);
      }
      menu.append(intents);
    }
  });
  menu.hidden = false;
  const caret = editor.view.coordsAtPos(state.from);
  const left = Math.max(8, Math.min(caret.left, window.innerWidth - 310));
  const below = window.innerHeight - caret.bottom >= 220;
  menu.style.left = `${left}px`;
  menu.style.top = below
    ? `${caret.bottom + 6}px`
    : `${Math.max(8, caret.top - Math.min(menu.offsetHeight, 320) - 6)}px`;
  menu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}

function chooseMenu(index: number, intent?: EditorAiIntent): void {
  const state = menuState;
  if (!state || !editor || !editor.isEditable) return;
  const current = menuAtCursor();
  if (
    !current ||
    current.kind !== state.kind ||
    current.from !== state.from ||
    current.to !== state.to ||
    current.query !== state.query
  ) {
    closeMenu();
    return;
  }
  if (state.kind === 'link') {
    const item = linkResults[index];
    if (!item) return;
    const target = editor.chain().focus().deleteRange({ from: state.from, to: state.to });
    closeMenu();
    target.insertInternalLink({ targetDocumentId: item.documentId, targetBlockId: null, label: item.label }).run();
    return;
  }
  const item = currentSlashItems(state)[index];
  if (!item) return;
  const blockId = editor.state.selection.$from.parent.attrs.blockId;
  const attrs = typeof blockId === 'string' ? { blockId } : {};
  const chain = editor.chain().focus().deleteRange({ from: state.from, to: state.to });
  closeMenu();
  switch (item.id) {
    case 'ask-ai': {
      if (!agentEnabled || !chain.run()) return;
      const { $from } = editor.state.selection;
      const blockText = $from.parent.textContent.trim();
      askAgent(blockText, $from.start(), $from.end(), intent?.prompt, true);
      break;
    }
    case 'html':
      htmlBridge.open(editor, { slash: { from: state.from, to: state.to } });
      break;
    case 'paragraph':
      chain.setNode('paragraph', attrs).run();
      break;
    case 'heading-1':
    case 'heading-2':
    case 'heading-3':
      chain.setNode('heading', { ...attrs, level: Number(item.id.at(-1)) }).run();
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
    case 'callout':
      chain.wrapIn('callout', { kind: 'note' }).run();
      break;
    case 'columns-2':
      chain.setColumns(2).run();
      break;
    case 'columns-3':
      chain.setColumns(3).run();
      break;
    case 'details':
      chain.setDetails().run();
      break;
    case 'table':
      chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
      break;
    case 'divider':
      chain.setHorizontalRule().run();
      break;
    case 'code-block':
      chain.setNode('codeBlock', attrs).run();
      break;
    case 'mermaid':
      chain.setCodeBlock({ ...attrs, language: 'mermaid' }).run();
      break;
    case 'diagram':
      chain
        .insertContent({
          type: 'diagram',
          attrs: { blockId: createBlockId(), title: '图表', sourceAssetId: null, previewAssetId: null },
        })
        .run();
      break;
    case 'image':
    case 'attachment':
      imagePaste.startPicker(editor, item.id, { from: state.from, to: state.to });
      break;
  }
}

element.addEventListener(
  'keydown',
  event => {
    if (!menuState || menu.hidden || isComposing || isImeComposing(event)) return;
    const count = menuState.kind === 'slash' ? currentSlashItems(menuState).length : linkResults.length;
    if (event.key === 'Escape') {
      event.preventDefault();
      suppressedMenu = `${menuState.kind}:${menuState.from}:${menuState.to}:${menuState.query}`;
      closeMenu();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (count) selectedIndex = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
      renderMenu();
    } else if (event.key === 'Enter' && count) {
      event.preventDefault();
      chooseMenu(selectedIndex);
    }
  },
  true,
);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => resizeTitle()).observe(element);
}
window.addEventListener('resize', () => {
  resizeTitle();
  if (menuState) renderMenu();
});
window.addEventListener(
  'scroll',
  () => {
    if (menuState) renderMenu();
  },
  true,
);

function assetImage(dom: HTMLElement, assetId: string, mime: string, alt: string | (() => string)): () => void {
  if (!assetId || !['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'].includes(mime)) return () => {};
  let active = true;
  let pending: number | undefined;

  function showFailure(message: string) {
    if (!active || !dom.isConnected) return;
    const feedback = document.createElement('div');
    feedback.className = 'native-asset-preview-status';
    feedback.setAttribute('role', 'alert');
    const text = document.createElement('span');
    text.textContent = message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '重试';
    retry.setAttribute('aria-label', '重试加载图片');
    retry.addEventListener('click', load, { once: true });
    feedback.append(text, retry);
    dom.replaceChildren(feedback);
  }

  function load() {
    const requestId = ++assetRequest;
    pending = requestId;
    const status = document.createElement('span');
    status.className = 'native-asset-preview-status';
    status.setAttribute('role', 'status');
    status.textContent = '正在加载图片…';
    dom.replaceChildren(status);
    assetReceivers.set(requestId, bytes => {
      pending = undefined;
      if (!active || !dom.isConnected) return;
      if (!bytes) {
        showFailure('图片暂时无法加载。');
        return;
      }
      const image = document.createElement('img');
      image.addEventListener(
        'load',
        () => {
          if (!active || !dom.isConnected) return;
          image.alt = typeof alt === 'function' ? alt() : alt;
          dom.replaceChildren(image);
        },
        { once: true },
      );
      image.addEventListener('error', () => showFailure('图片无法解码。'), { once: true });
      image.src = `data:${mime};base64,${bytes}`;
    });
    // The first load can start before the node view has been attached.
    queueMicrotask(() => {
      if (assetReceivers.has(requestId)) emit('assetRead', { assetId, requestId });
    });
  }

  load();
  return () => {
    active = false;
    if (pending !== undefined) assetReceivers.delete(pending);
  };
}

const nativeAssets = createNativeAssets(assetImage, emit, imagePaste);

const diagramBridge = new DiagramBridge(emit, assetImage);
const NativeDiagram = diagramBridge.extension();

format?.addEventListener('mousedown', event => event.preventDefault());
format?.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!editor?.isEditable || !button) return;
  const chain = editor.chain().focus();
  switch (button.dataset.action) {
    case 'bold':
      chain.toggleBold().run();
      break;
    case 'italic':
      chain.toggleItalic().run();
      break;
    case 'list':
      chain.toggleBulletList().run();
      break;
    case 'task':
      chain.toggleTaskList().run();
      break;
    case 'table':
      chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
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

window.dontskbReceive = message => {
  if (message.type === 'probe') {
    emit('ready', { schema: CURRENT_CONTENT_SCHEMA_VERSION });
    return;
  }
  if (message.type === 'appearance') {
    document.documentElement.dataset.theme = message.theme;
    document.documentElement.dataset.font = message.serif ? 'serif' : 'sans';
    document.documentElement.dataset.width = message.wide ? 'wide' : 'standard';
    resizeTitle();
    return;
  }
  if (message.type === 'open') {
    try {
      const content = parseOpenDocument(message.content);
      clearTimeout(pendingUpdate);
      pendingUpdate = undefined;
      clearTimeout(blockHighlight);
      findReplace.close();
      blockToolbar.close();
      selectionToolbar.close();
      linkCard.close();
      referencePreview.close();
      diagramBridge.reset();
      htmlBridge.reset();
      editor?.destroy();
      editor = undefined;
      imagePaste.reset();
      agentAnswer.reset();
      closeMenu();
      assetReceivers.clear();
      const openedSession = message.session;
      session = openedSession;
      imagePaste.setScope(message.workspaceId, message.origin);
      sequence = 0;
      baselineDoc = undefined;
      lastPublishedDoc = undefined;
      hasPublishedEdit = false;
      bodyComposing = false;
      titleComposing = false;
      isComposing = false;
      readOnly = !!message.readOnly;
      const showTitle = typeof message.showTitle === 'boolean' ? message.showTitle : !readOnly;
      const initialTitle = typeof message.title === 'string' ? normalizeTitleValue(message.title) : '';
      titleInput.value = initialTitle;
      baselineTitle = initialTitle;
      lastEmittedTitle = initialTitle;
      titleInput.hidden = !showTitle;
      agentEnabled = message.agentEnabled === true && !readOnly;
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
          updateMenu();
        },
        onSelectionUpdate: updateMenu,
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
      syncTitleEditability();
      resizeTitle();
      if (format) format.hidden = readOnly;
      let finished = false;
      const finishOpen = () => {
        if (finished || session !== openedSession || !editor) return;
        finished = true;
        baselineDoc = editor.state.doc;
        lastPublishedDoc = editor.state.doc;
        baselineTitle = titleInput.value;
        lastEmittedTitle = titleInput.value;
        hasPublishedEdit = false;
        emit('opened', {
          content: editor.getJSON(),
          title: titleInput.value,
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
      titleInput.hidden = true;
      emit('error', { message: '无法加载这篇文章的正文。' });
    }
    return;
  }
  if (message.session !== session || !editor) return;
  if (message.type === 'focusBody') {
    return focusBodyStart();
  }
  if (message.type === 'focusTitle') {
    return focusTitleField('end');
  }
  if (message.type === 'setTitle' && typeof message.title === 'string') {
    if (titleComposing) return false;
    const next = normalizeTitleValue(message.title);
    if (titleInput.value !== next) {
      const focused = document.activeElement === titleInput;
      const start = titleInput.selectionStart ?? next.length;
      const end = titleInput.selectionEnd ?? next.length;
      titleInput.value = next;
      if (focused) {
        titleInput.setSelectionRange(Math.min(start, next.length), Math.min(end, next.length));
      }
      resizeTitle();
    }
    baselineTitle = next;
    lastEmittedTitle = next;
    return true;
  }
  if (message.type === 'htmlApply' && typeof message.requestId === 'number') {
    htmlBridge.apply(editor, message.requestId, message.attributes);
    return;
  }
  if (message.type === 'htmlCancel') {
    htmlBridge.cancel(message.requestId);
    return;
  }
  if (message.type === 'diagramUpdate') {
    diagramBridge.apply(message);
    return;
  }
  if (message.type === 'diagramCancel') {
    diagramBridge.cancel(message.requestId);
    return;
  }
  if (message.type === 'clipboardScope') {
    imagePaste.setScope(message.workspaceId, message.origin);
    return;
  }
  if (message.type === 'insertAgentAnswer' && typeof message.requestId === 'number') {
    const { requestId, mode, markdown, excerptId } = message;
    let result = 'unavailable';
    if (
      agentEnabled &&
      !isComposing &&
      editor.isEditable &&
      markdown?.trim() &&
      markdown.length <= 131072 &&
      (mode === 'cursor' || mode === 'append' || mode === 'replace')
    ) {
      try {
        result = agentAnswer.insert(editor, { id: requestId, mode, markdown: markdown.trim(), excerptId });
        if (result === 'inserted') publishDocument();
      } catch {
        result = 'invalid';
      }
    }
    emit('agentAnswerInserted', { requestId, result });
    return;
  }
  if (message.type === 'openFindReplace') {
    return findReplace.open();
  }
  if (message.type === 'documentPreview' && typeof message.requestId === 'number') {
    referencePreview.receive(message.requestId, message.title, message.excerpt);
    return;
  }
  if (message.type === 'closeDocumentPreview') {
    referencePreview.close();
    return;
  }
  if (message.type === 'focusBlock' && typeof message.blockId === 'string') {
    revealBlock(editor, message.blockId, message.highlight === true);
    return;
  }
  if (
    message.type === 'documentResults' &&
    message.requestId === linkRequest &&
    menuState?.kind === 'link' &&
    Array.isArray(message.items)
  ) {
    linkResults = message.items
      .filter(
        (item): item is LinkItem =>
          typeof item === 'object' &&
          item !== null &&
          typeof item.documentId === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.documentId) &&
          typeof item.label === 'string' &&
          item.label.trim().length > 0,
      )
      .slice(0, 50);
    renderMenu();
    return;
  }
  if (message.type === 'cancelAssetTransfer' && typeof message.requestId === 'number') {
    imagePaste.cancel(editor, message.requestId);
    return;
  }
  if (message.type === 'assetTransferUploading' && typeof message.requestId === 'number') {
    imagePaste.uploading(editor, message.requestId);
    return;
  }
  if (message.type === 'assetTransferFailed' && typeof message.requestId === 'number') {
    imagePaste.failed(editor, message.requestId, message.message);
    return;
  }
  if (
    message.type === 'insertTransferredAsset' &&
    editor.isEditable &&
    !isComposing &&
    !editor.view.composing &&
    typeof message.requestId === 'number' &&
    message.assetId &&
    message.filename &&
    message.mimeType &&
    Number.isInteger(message.size)
  ) {
    imagePaste.insert(editor, {
      requestId: message.requestId,
      assetId: message.assetId,
      filename: message.filename,
      mimeType: message.mimeType,
      size: message.size!,
      image: message.image === true,
    });
    return;
  }
  if (message.type === 'asset' && typeof message.requestId === 'number') {
    assetReceivers.get(message.requestId)?.(message.bytes);
    assetReceivers.delete(message.requestId);
    return;
  }
  if (message.type === 'snapshot') {
    if (!isComposing && message.freeze && editor.isEditable) {
      editor.setEditable(false, false);
      syncTitleEditability();
      nativeAssets.syncEditability();
      closeMenu();
      findReplace.close();
      blockToolbar.close();
      selectionToolbar.close();
      linkCard.close();
      referencePreview.close();
    }
    emit('snapshot', {
      requestId: message.requestId,
      content: isComposing ? null : editor.getJSON(),
      title: isComposing ? null : titleInput.value,
      dirty: isComposing ? null : isDirty(),
    });
  }
  if (message.type === 'resume' && !readOnly && !editor.isEditable) {
    editor.setEditable(true, false);
    syncTitleEditability();
    nativeAssets.syncEditability();
    updateMenu();
  }
};

emit('ready', { schema: CURRENT_CONTENT_SCHEMA_VERSION });
