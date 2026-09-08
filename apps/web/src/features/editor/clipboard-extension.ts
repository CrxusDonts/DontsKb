import {
  BLOCK_ID_NODE_TYPES,
  parseDiagramAttributes,
  validateColumns,
  validateColorMark,
  isEditorColor,
  validateTableAttributes,
  validateTableGeometry,
  CURRENT_CONTENT_SCHEMA_VERSION,
  calloutKindSchema,
  duplicateBlockWithFreshIds,
  fromMarkdown,
  normalizeSafeLink,
  parseAssetBlockAttributes,
  parseCalloutAttributes,
  parseEditorDocument,
  parseInternalLinkAttributes,
  repairMissingBlockIds,
  type EditorBlock,
  type EditorDocument,
} from '@dontskb/editor';
import { Extension } from '@tiptap/react';
import { DOMParser as ProseMirrorDOMParser, Fragment, Slice, type Node as ProseMirrorNode, type Schema } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const allowedTags = new Set(['details','summary','p','div','span','aside','h1','h2','h3','h4','h5','h6','strong','b','em','i','s','del','strike','u','mark','a','ul','ol','li','blockquote','pre','code','br','hr','table','thead','tbody','tfoot','tr','td','th']);
const discardedTags = new Set(['script','style','iframe','object','embed','svg','math','template','noscript','head']);
const blockIdNodeTypes = new Set<string>(BLOCK_ID_NODE_TYPES);
const internalClipboardAttribute = 'data-dontskb-clipboard';
const internalClipboardFormat = 'dontskb-prosemirror-slice';
const internalClipboardTransportVersion = 1;

export const INTERNAL_CLIPBOARD_MIME = 'application/x-dontskb-prosemirror-slice+json';

interface ClipboardExtensionOptions {
  workspaceId: string | undefined;
}

interface InternalClipboardPayload {
  format: typeof internalClipboardFormat;
  transportVersion: typeof internalClipboardTransportVersion;
  origin: string;
  workspaceId: string;
  contentSchemaVersion: typeof CURRENT_CONTENT_SCHEMA_VERSION;
  slice: {
    content: unknown[];
    openStart: number;
    openEnd: number;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === allowed.length && keys.every(key => allowed.includes(key));
}

function validateCanonicalNodeAttributes(type: string, attrs: Record<string, unknown> | undefined): void {
  if (attrs?.textAlign != null && (typeof attrs.textAlign !== 'string' || !['left', 'center', 'right'].includes(attrs.textAlign))) throw new Error('Invalid clipboard alignment.');
  if (type === 'heading' && (!Number.isSafeInteger(attrs?.level) || (attrs!.level as number) < 1 || (attrs!.level as number) > 6)) {
    throw new Error('Invalid clipboard heading level.');
  }
  if (type === 'orderedList' && (!Number.isSafeInteger(attrs?.start) || (attrs!.start as number) < 1)) {
    throw new Error('Invalid clipboard ordered-list start.');
  }
  if (type === 'taskItem' && typeof attrs?.checked !== 'boolean') {
    throw new Error('Invalid clipboard task state.');
  }
  if (type === 'codeBlock' && attrs?.language !== null && typeof attrs?.language !== 'string') {
    throw new Error('Invalid clipboard code language.');
  }
}

function validateCanonicalMarkAttributes(type: string, attrs: Record<string, unknown> | undefined): void {
  validateColorMark(type, attrs);
  if (type !== 'link') return;
  if (typeof attrs?.href !== 'string' || normalizeSafeLink(attrs.href) === null) {
    throw new Error('Unsafe clipboard link.');
  }
  for (const name of ['target', 'rel', 'class', 'title']) {
    if (attrs?.[name] !== undefined && attrs[name] !== null && typeof attrs[name] !== 'string') {
      throw new Error('Invalid clipboard link attribute.');
    }
  }
}

function validateClipboardNode(value: unknown, schema: Schema, blockIds: Set<string>): EditorBlock {
  if (!isRecord(value) || !hasOnlyKeys(value, ['type', 'attrs', 'content', 'text', 'marks'].filter(key => key in value))) {
    throw new Error('Invalid clipboard node.');
  }
  if (typeof value.type !== 'string' || schema.nodes[value.type] === undefined) {
    throw new Error('Unknown clipboard node.');
  }
  if (value.attrs !== undefined && !isRecord(value.attrs)) {
    throw new Error('Invalid clipboard node attributes.');
  }
  const nodeType = schema.nodes[value.type]!;
  for (const attributeName of Object.keys(value.attrs ?? {})) {
    if (!(attributeName in (nodeType.spec.attrs ?? {}))) {
      throw new Error('Unknown clipboard node attribute.');
    }
  }
  validateCanonicalNodeAttributes(value.type, value.attrs);
  validateTableAttributes(value as EditorBlock);
  if (blockIdNodeTypes.has(value.type)) {
    const blockId = value.attrs?.blockId;
    if (typeof blockId !== 'string' || blockId.trim().length === 0 || blockIds.has(blockId)) {
      throw new Error('Invalid clipboard block identity.');
    }
    blockIds.add(blockId);
  }
  if (value.type === 'assetImage' || value.type === 'attachment') {
    parseAssetBlockAttributes(value.attrs);
  } else if (value.type === 'diagram') {
    parseDiagramAttributes(value.attrs);
  } else if (value.type === 'internalLink') {
    parseInternalLinkAttributes(value.attrs);
  } else if (value.type === 'callout') {
    parseCalloutAttributes(value.attrs);
  }
  if (value.content !== undefined && !Array.isArray(value.content)) {
    throw new Error('Invalid clipboard node content.');
  }
  for (const child of value.content ?? []) validateClipboardNode(child, schema, blockIds);
  if (value.marks !== undefined && !Array.isArray(value.marks)) {
    throw new Error('Invalid clipboard marks.');
  }
  for (const mark of value.marks ?? []) {
    if (!isRecord(mark) || !hasOnlyKeys(mark, ['type', 'attrs'].filter(key => key in mark)) || typeof mark.type !== 'string') {
      throw new Error('Invalid clipboard mark.');
    }
    const markType = schema.marks[mark.type];
    if (markType === undefined || (mark.attrs !== undefined && !isRecord(mark.attrs))) {
      throw new Error('Unknown clipboard mark.');
    }
    for (const attributeName of Object.keys(mark.attrs ?? {})) {
      if (!(attributeName in (markType.spec.attrs ?? {}))) {
        throw new Error('Unknown clipboard mark attribute.');
      }
    }
    validateCanonicalMarkAttributes(mark.type, mark.attrs);
  }
  const node = value as EditorBlock;
  const parsedNode = schema.nodeFromJSON(node);
  parsedNode.check();
  if (node.type === 'table') validateTableGeometry(parsedNode);
  return node;
}

function validatedSlice(value: unknown, schema: Schema): Slice {
  if (!isRecord(value) || !hasOnlyKeys(value, ['content', 'openStart', 'openEnd'])) {
    throw new Error('Invalid clipboard Slice.');
  }
  if (!Array.isArray(value.content) || !Number.isSafeInteger(value.openStart) || !Number.isSafeInteger(value.openEnd)) {
    throw new Error('Invalid clipboard Slice bounds.');
  }
  const openStart = value.openStart as number;
  const openEnd = value.openEnd as number;
  if (openStart < 0 || openEnd < 0) throw new Error('Invalid clipboard Slice bounds.');
  const blockIds = new Set<string>();
  const blocks = value.content.map(node => validateClipboardNode(node, schema, blockIds));
  if (blocks.some(block => block.type === 'columns' && !validateColumns(block))) throw new Error('Invalid clipboard columns.');
  const fragment = Fragment.fromArray(blocks.map(node => schema.nodeFromJSON(node)));
  const maximum = Slice.maxOpen(fragment);
  if (openStart > maximum.openStart || openEnd > maximum.openEnd) {
    throw new Error('Invalid clipboard Slice openness.');
  }
  return new Slice(fragment, openStart, openEnd);
}

function payloadForSlice(slice: Slice, workspaceId: string): InternalClipboardPayload {
  return {
    format: internalClipboardFormat,
    transportVersion: internalClipboardTransportVersion,
    origin: window.location.origin,
    workspaceId,
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    slice: {
      content: slice.content.toJSON(),
      openStart: slice.openStart,
      openEnd: slice.openEnd,
    },
  };
}

function markerPayload(html: string): string {
  const source = document.createElement('template');
  source.innerHTML = html;
  return source.content.querySelector(`[${internalClipboardAttribute}]`)?.getAttribute(internalClipboardAttribute) ?? '';
}

function readInternalSlice(data: DataTransfer, schema: Schema, workspaceId: string): Slice | null {
  const candidates = [data.getData(INTERNAL_CLIPBOARD_MIME), markerPayload(data.getData('text/html'))];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const payload: unknown = JSON.parse(candidate);
      if (
        !isRecord(payload)
        || !hasOnlyKeys(payload, ['format', 'transportVersion', 'origin', 'workspaceId', 'contentSchemaVersion', 'slice'])
        || payload.format !== internalClipboardFormat
        || payload.transportVersion !== internalClipboardTransportVersion
        || payload.origin !== window.location.origin
        || payload.workspaceId !== workspaceId
        || (payload.contentSchemaVersion !== 5 && payload.contentSchemaVersion !== 6 && payload.contentSchemaVersion !== CURRENT_CONTENT_SCHEMA_VERSION)
      ) {
        continue;
      }
      if (payload.contentSchemaVersion === 5) {
        const hasFutureNodes = (value: unknown): boolean => {
          if (!isRecord(value)) return false;
          return ['columns', 'column', 'diagram'].includes(String(value.type))
            || (value.type === 'assetImage' && isRecord(value.attrs) && ('widthPercent' in value.attrs || 'alignment' in value.attrs))
            || (Array.isArray(value.content) && value.content.some(hasFutureNodes));
        };
        if (hasFutureNodes(payload.slice)) continue;
      }
      if (payload.contentSchemaVersion === 6) {
        const hasNewLayout = (value: unknown): boolean => isRecord(value) && (
          (value.type === 'diagram' && isRecord(value.attrs) && ('widthPercent' in value.attrs || 'alignment' in value.attrs))
          || (Array.isArray(value.content) && value.content.some(hasNewLayout))
        );
        if (hasNewLayout(payload.slice)) continue;
      }
      const slice = validatedSlice(payload.slice, schema);
      const freshContent = slice.content.toJSON().map((node: EditorBlock) => duplicateBlockWithFreshIds(node));
      return validatedSlice({ content: freshContent, openStart: slice.openStart, openEnd: slice.openEnd }, schema);
    } catch {
      // An untrusted or future payload must fall through to ordinary HTML/text.
    }
  }
  return null;
}

function markedClipboardHtml(dom: HTMLElement, payload: string): string {
  let marker = dom.firstElementChild;
  if (marker === null) {
    marker = document.createElement('div');
    while (dom.firstChild !== null) marker.append(dom.firstChild);
    dom.append(marker);
  }
  marker.setAttribute(internalClipboardAttribute, payload);
  return dom.innerHTML;
}

function nodePlainText(node: ProseMirrorNode): string {
  if (node.isText) return node.text ?? '';
  if (node.type.name === 'hardBreak') return '\n';
  if (node.type.name === 'internalLink') {
    const link = parseInternalLinkAttributes(node.attrs);
    const block = link.targetBlockId === null ? '' : `?block=${encodeURIComponent(link.targetBlockId)}`;
    return `${link.label} (${new URL(`/documents/${link.targetDocumentId}${block}`, window.location.origin).href})`;
  }
  if (node.type.name === 'assetImage') {
    const asset = parseAssetBlockAttributes(node.attrs);
    return asset.alt?.trim() || asset.filename;
  }
  if (node.type.name === 'diagram') return parseDiagramAttributes(node.attrs).title;
  if (node.type.name === 'attachment') return parseAssetBlockAttributes(node.attrs).filename;
  const children: string[] = [];
  node.forEach(child => children.push(nodePlainText(child)));
  return children.join(node.type.name === 'tableRow' ? '\t' : node.inlineContent ? '' : '\n');
}

function plainTextForSlice(slice: Slice, fallback: string): string {
  try {
    const blocks: string[] = [];
    slice.content.forEach(node => blocks.push(nodePlainText(node)));
    return blocks.join('\n\n');
  } catch {
    return fallback;
  }
}

function structuredHtml(html: string, schema: Schema): EditorDocument {
  // Template contents stay inert, including resource elements. Only new whitelisted
  // elements enter the parser; no source DOM or source attributes enter the editor.
  const source = document.createElement('template');
  source.innerHTML = html;
  const clean = document.createElement('div');
  function copy(node: Node, parent: HTMLElement) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.textContent ?? ''));
      return;
    }
    if (!(node instanceof Element)) return;
    const tag = node.localName.toLowerCase();
    if (discardedTags.has(tag)) return;
    if (tag === 'img') {
      parent.append(document.createTextNode(node.getAttribute('alt') || '图片'));
      return;
    }
    let target = parent;
    if (allowedTags.has(tag)) {
      target = document.createElement(tag);
      if (tag === 'div' && node.getAttribute('data-type') === 'detailsContent') target.setAttribute('data-type', 'detailsContent');
      const textAlign = (node as HTMLElement).style?.textAlign;
      if (textAlign && ['left', 'center', 'right'].includes(textAlign) && ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'summary'].includes(tag)) target.style.textAlign = textAlign;
      if (tag === 'span' && isEditorColor(node.getAttribute('data-text-color'))) target.setAttribute('data-text-color', node.getAttribute('data-text-color')!);
      if (tag === 'mark' && isEditorColor(node.getAttribute('data-color'), true)) target.setAttribute('data-color', node.getAttribute('data-color')!);
      if (tag === 'td' || tag === 'th') {
        for (const name of ['colspan', 'rowspan']) {
          const value = Number(node.getAttribute(name));
          if (Number.isSafeInteger(value) && value >= 1 && value <= 100) target.setAttribute(name, String(value));
        }
        const align = node.getAttribute('align');
        if (align && ['left', 'center', 'right'].includes(align)) target.setAttribute('align', align);
      }
      if (tag === 'aside') {
        const kind = calloutKindSchema.safeParse(node.getAttribute('data-callout-kind'));
        if (kind.success) target.setAttribute('data-callout-kind', kind.data);
      }
      if (tag === 'ul' && node.getAttribute('data-type') === 'taskList') target.setAttribute('data-type', 'taskList');
      if (tag === 'li' && parent.matches('ul[data-type="taskList"]') && node.getAttribute('data-type') === 'taskItem') {
        target.setAttribute('data-type', 'taskItem');
        target.setAttribute('data-checked', node.getAttribute('data-checked') === 'true' ? 'true' : 'false');
      }
      if (tag === 'a') {
        const sourceHref = node.getAttribute('href') ?? '';
        const href = /^(?:https?:|mailto:)/i.test(sourceHref) ? normalizeSafeLink(sourceHref) : null;
        if (href !== null) target.setAttribute('href', href);
      }
      if (tag === 'ol' && /^\d+$/.test(node.getAttribute('start') ?? '')) target.setAttribute('start', node.getAttribute('start')!);
      if (tag === 'code') {
        const language = /(?:^|\s)language-([\w#+.-]+)(?:\s|$)/.exec(node.getAttribute('class') ?? '')?.[1];
        if (language) target.className = `language-${language}`;
      }
      parent.append(target);
    } else if (['tr','td','th'].includes(tag)) {
      target = document.createElement('p');
      parent.append(target);
    }
    for (const child of node.childNodes) copy(child, target);
  }
  for (const child of source.content.childNodes) copy(child, clean);
  const parsed = ProseMirrorDOMParser.fromSchema(schema).parse(clean).toJSON() as EditorDocument;
  return parseEditorDocument(repairMissingBlockIds(parsed));
}

export const ClipboardExtension = Extension.create<ClipboardExtensionOptions>({
  name: 'structuredClipboard',
  // Own text/HTML policy before the stock Link and CodeBlock paste handlers.
  priority: 1100,
  addOptions() {
    return { workspaceId: undefined };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const { workspaceId } = this.options;
    let composing = false;
    return [new Plugin({
      key: new PluginKey('structuredClipboard'),
      props: {
        handleDOMEvents: {
          compositionstart: () => { composing = true; return false; },
          compositionend: () => { composing = false; return false; },
          copy(view, event) {
            if (composing || view.composing || workspaceId === undefined || view.state.selection.empty || event.clipboardData === null) return false;
            const serialized = view.serializeForClipboard(view.state.selection.content());
            const payload = JSON.stringify(payloadForSlice(serialized.slice, workspaceId));
            event.clipboardData.clearData();
            event.clipboardData.setData('text/html', markedClipboardHtml(serialized.dom, payload));
            event.clipboardData.setData('text/plain', plainTextForSlice(serialized.slice, serialized.text));
            try {
              event.clipboardData.setData(INTERNAL_CLIPBOARD_MIME, payload);
            } catch {
              // WebKit may reject custom clipboard MIME types; HTML carries the same validated payload.
            }
            event.preventDefault();
            return true;
          },
          cut(view, event) {
            if (!editor.isEditable || composing || view.composing || workspaceId === undefined || view.state.selection.empty || event.clipboardData === null) return false;
            const serialized = view.serializeForClipboard(view.state.selection.content());
            const payload = JSON.stringify(payloadForSlice(serialized.slice, workspaceId));
            event.clipboardData.clearData();
            event.clipboardData.setData('text/html', markedClipboardHtml(serialized.dom, payload));
            event.clipboardData.setData('text/plain', plainTextForSlice(serialized.slice, serialized.text));
            try {
              event.clipboardData.setData(INTERNAL_CLIPBOARD_MIME, payload);
            } catch {
              // WebKit may reject custom clipboard MIME types; HTML carries the same validated payload.
            }
            event.preventDefault();
            view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
            return true;
          },
        },
        handlePaste(view, event) {
          const data = event.clipboardData;
          if (!editor.isEditable || composing || view.composing || !data || data.files.length || [...data.types].includes('Files')) return false;
          const plain = data.getData('text/plain').replace(/\r\n?/g, '\n');
          const html = data.getData('text/html');
          if (!plain && !html) return false;
          const transaction = view.state.tr;
          if (view.state.selection.$from.parent.type.spec.code) {
            view.dispatch(transaction.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
            return true;
          }
          if (workspaceId !== undefined) {
            const internalSlice = readInternalSlice(data, view.state.schema, workspaceId);
            if (internalSlice !== null) {
              try {
                const pasted = transaction.replaceSelection(internalSlice);
                if (!validateColumns(pasted.doc.toJSON())) {
                  // A transaction filter rejects nested columns without throwing.
                  // Preserve readable clipboard content instead of consuming a silent no-op.
                  view.dispatch(view.state.tr.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
                  return true;
                }
                view.dispatch(pasted.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
                return true;
              } catch {
                // A structurally valid Slice may still be invalid at this selection; use the safe fallback.
              }
            }
          }
          const href = /^(?:https?:\/\/|mailto:|www\.)/i.test(plain.trim()) ? normalizeSafeLink(plain) : null;
          if (href && !view.state.selection.empty) {
            const { from, to } = view.state.selection;
            view.dispatch(transaction.addMark(from, to, view.state.schema.marks.link!.create({ href })).setMeta('paste', true).setMeta('uiEvent', 'paste'));
            return true;
          }
          let slice: Slice;
          try {
            const content = html ? structuredHtml(html, view.state.schema) : fromMarkdown(plain).content;
            const nodes = content.content!.map(node => view.state.schema.nodeFromJSON(node));
            // Only paragraphs are open for inline insertion. Opening a defining
            // callout or list would discard its wrapper when pasted into text.
            slice = new Slice(Fragment.fromArray(nodes), nodes[0]?.type.name === 'paragraph' ? 1 : 0, nodes.at(-1)?.type.name === 'paragraph' ? 1 : 0);
          } catch {
            // Preserve clipboard text if a parser cannot represent an unusual fragment.
            view.dispatch(view.state.tr.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
            return true;
          }
          view.dispatch(transaction.replaceSelection(slice).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
          return true;
        },
      },
    })];
  },
});
