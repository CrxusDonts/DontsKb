import { buildImageReplacement, createBlockId, fromMarkdown, validateColumns } from '@dontskb/editor';
import { type Editor, Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, Slice, type Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import {
  INTERNAL_CLIPBOARD_MIME,
  payloadForSlice,
  plainTextForSlice,
  readInternalSlice,
} from '../../web/src/features/editor/clipboard/clipboard-codec';
import {
  markedClipboardHtml,
  markerPayload,
  structuredHtml,
} from '../../web/src/features/editor/clipboard/clipboard-html';

type Replacement = { blockId: string; assetId: string };
type PendingTarget = {
  position: number;
  kind: 'image' | 'attachment' | 'auto';
  slash?: { from: number; to: number; text: string };
  replacement?: Replacement;
};
type Pending = PendingTarget & { failed: boolean; message?: string };
type Meta = {
  add?: PendingTarget & { id: number };
  remove?: number;
  failed?: { id: number; message?: string };
  uploading?: number;
};
const key = new PluginKey<Map<number, Pending>>('nativeImagePaste');

function matchesImage(node: Node | null, target: Replacement) {
  return node?.type.name === 'assetImage' &&
    node.attrs.blockId === target.blockId &&
    node.attrs.assetId === target.assetId;
}

function replacementPosition(doc: Node, position: number, target: Replacement): number | undefined {
  if (matchesImage(doc.nodeAt(position), target)) return position;
  // A block move may delete and reinsert it in one transaction.
  let found: number | undefined;
  doc.descendants((node, pos) => {
    if (found !== undefined) return false;
    if (!matchesImage(node, target)) return true;
    found = pos;
    return false;
  });
  return found;
}

function imageAnchor(view: EditorView): number {
  const selection = view.dom.ownerDocument.getSelection();
  let start = view.state.selection.from;
  if (
    selection?.anchorNode &&
    selection.focusNode &&
    view.dom.contains(selection.anchorNode) &&
    view.dom.contains(selection.focusNode)
  ) {
    try {
      // A native paste can follow a click before the editor observes selectionchange.
      start = Math.min(
        view.posAtDOM(selection.anchorNode, selection.anchorOffset),
        view.posAtDOM(selection.focusNode, selection.focusOffset),
      );
    } catch {
      // Use the current editor selection if the DOM no longer maps to the document.
    }
  }
  const resolved = view.state.doc.resolve(start);
  return resolved.depth === 0 ? resolved.pos : resolved.before(1);
}

function looksLikeMarkdown(plain: string): boolean {
  const trimmed = plain.trim();
  return (
    /^#{1,6}\s+\S/m.test(trimmed) ||
    /^```[^\n]*\n[\s\S]*?^```\s*$/m.test(trimmed) ||
    /^[ \t]*[-*+]\s+(?:\[[ xX]\]\s+)?\S/m.test(trimmed) ||
    /^[ \t]*\d+\.\s+\S/m.test(trimmed) ||
    /^>\s+\S/m.test(trimmed) ||
    /^(?:---+|\*\*\*+|___+)\s*$/m.test(trimmed) ||
    /(?:^|[^\w\\])(\*\*|__)(?=\S)([^\n]*?\S)\1(?![\w])/m.test(trimmed) ||
    /\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)/.test(trimmed)
  );
}
function hasSemanticHtml(html: string): boolean {
  const template = document.createElement('template');
  template.innerHTML = html;
  return (
    template.content.querySelector(
      'h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,details,aside,a[href],strong,b,em,i,u,s,del,strike,mark,hr,img,[data-text-color],[data-callout-kind],[data-type="taskList"],code[class*="language-"]',
    ) !== null
  );
}

export class ImagePasteBridge {
  private nextId = 0;
  private completed = new Set<number>();
  private scope: { workspaceId: string; origin: string } | undefined;
  setScope(workspaceId: unknown, origin: unknown): void {
    this.scope = undefined;
    if (typeof workspaceId !== 'string' || !workspaceId || typeof origin !== 'string') return;
    try {
      const url = new URL(origin);
      if (url.origin === origin && ['https:', 'http:'].includes(url.protocol)) this.scope = { workspaceId, origin };
    } catch {
      /* identity not available */
    }
  }
  constructor(
    private readonly emit: (type: string, fields?: Record<string, unknown>) => void,
    private readonly getSession: () => string | undefined,
    private readonly isComposing: () => boolean,
  ) {}
  reset(): void {
    this.completed.clear();
  }
  extension(): Extension {
    const bridge = this;
    return Extension.create({
      name: 'nativeImagePaste',
      priority: 1200,
      addProseMirrorPlugins() {
        const editor = this.editor;
        return [
          new Plugin({
            key,
            state: {
              init: () => new Map<number, Pending>(),
              apply(transaction, old) {
                const next = new Map<number, Pending>();
                for (const [id, value] of old) {
                  const mapped = transaction.mapping.mapResult(value.position, value.replacement ? 1 : -1);
                  if (value.replacement && transaction.docChanged) {
                    const position = replacementPosition(transaction.doc, mapped.pos, value.replacement);
                    if (position !== undefined) next.set(id, { ...value, position });
                    continue;
                  }
                  if (!mapped.deleted) {
                    const slash = value.slash && { ...value.slash, from: transaction.mapping.map(value.slash.from, 1), to: transaction.mapping.map(value.slash.to, -1) };
                    next.set(id, { ...value, position: mapped.pos, slash });
                  }
                }
                const meta = transaction.getMeta(key) as Meta | undefined;
                if (meta?.add) next.set(meta.add.id, { ...meta.add, failed: false });
                if (meta?.remove !== undefined) next.delete(meta.remove);
                if (meta?.uploading !== undefined) {
                  const entry = next.get(meta.uploading);
                  if (entry) next.set(meta.uploading, { ...entry, failed: false });
                }
                if (meta?.failed !== undefined) {
                  const entry = next.get(meta.failed.id);
                  if (entry) next.set(meta.failed.id, { ...entry, failed: true, message: meta.failed.message });
                }
                return next;
              },
            },
            view() {
              let previous = new Set<number>();
              return {
                update(view) {
                  const current = new Set((key.getState(view.state) ?? new Map()).keys());
                  for (const id of previous)
                    if (!current.has(id) && !bridge.completed.has(id))
                      bridge.emit('assetTransferCancel', { requestId: id });
                  previous = current;
                },
              };
            },
            props: {
              handleDOMEvents: {
                copy(view, event) {
                  return bridge.copy(view, event, false);
                },
                cut(view, event) {
                  return bridge.copy(view, event, true);
                },
              },
              decorations(state) {
                const entries = key.getState(state) ?? new Map();
                return DecorationSet.create(
                  state.doc,
                  [...entries].map(([id, pending]) =>
                    Decoration.widget(
                      pending.position,
                      () => {
                        const element = document.createElement('section');
                        element.className = 'asset-upload-placeholder';
                        element.setAttribute('role', 'status');
                        element.textContent = pending.failed ? `${pending.message || '上传失败'} ` : pending.replacement ? '正在替换图片… ' : '上传中… ';
                        if (pending.failed) {
                          const retry = document.createElement('button');
                          retry.type = 'button';
                          retry.textContent = '重试上传';
                          retry.onclick = () => bridge.emit('assetTransferRetry', { requestId: id });
                          element.append(retry);
                        }
                        const remove = document.createElement('button');
                        remove.type = 'button';
                        remove.textContent = pending.replacement ? '取消替换' : '移除上传';
                        remove.onclick = () => {
                          if (!editor.isDestroyed)
                            editor.view.dispatch(editor.state.tr.setMeta(key, { remove: id } satisfies Meta));
                        };
                        element.append(remove);
                        return element;
                      },
                      { key: `paste-${id}-${pending.failed}`, side: -1, stopEvent: () => true },
                    ),
                  ),
                );
              },
              handleDrop(view, event, _slice, moved) {
                if (moved || !editor.isEditable || view.composing || bridge.isComposing()) return false;
                const file = event.dataTransfer?.files[0];
                if (!file) return false;
                // The first file follows the same HTML authoring route as the Web editor.
                if (/\.html?$/i.test(file.name) || file.type === 'text/html') return false;
                event.preventDefault();
                const point = view.posAtCoords({ left: event.clientX, top: event.clientY });
                if (!point) return true;
                const resolved = view.state.doc.resolve(point.pos);
                const position = resolved.depth === 0 ? resolved.pos : resolved.before(1);
                bridge.startFile(editor, file, 'auto', 'drop', position);
                return true;
              },
              handlePaste(view, event) {
                if (!editor.isEditable || view.composing || bridge.isComposing()) return false;
                const data = event.clipboardData;
                if (!data) return false;
                const file = [...data.files].find(item => item.type.startsWith('image/'));
                if (!file) {
                  if (
                    data.files.length ||
                    [...data.types].includes('Files') ||
                    view.state.selection.$from.parent.type.spec.code
                  )
                    return false;
                  const plain = data.getData('text/plain').replace(/\r\n?/g, '\n');
                  const html = data.getData('text/html');
                  if (!plain && !html) return false;
                  if (bridge.scope) {
                    const slice = readInternalSlice(
                      [data.getData(INTERNAL_CLIPBOARD_MIME), markerPayload(html)],
                      view.state.schema,
                      bridge.scope.workspaceId,
                      bridge.scope.origin,
                    );
                    if (slice) {
                      try {
                        const transaction = view.state.tr.replaceSelection(slice);
                        if (validateColumns(transaction.doc.toJSON())) {
                          view.dispatch(
                            transaction.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView(),
                          );
                          return true;
                        }
                      } catch {
                        /* Fall through to the sanitized external content. */
                      }
                    }
                  }
                  if (!html && !looksLikeMarkdown(plain)) return false;
                  try {
                    const preferMarkdown =
                      Boolean(plain) && (!html || (!hasSemanticHtml(html) && looksLikeMarkdown(plain)));
                    const content = preferMarkdown
                      ? fromMarkdown(plain).content
                      : structuredHtml(html, view.state.schema);
                    const nodes = (content.content ?? []).map(node => view.state.schema.nodeFromJSON(node));
                    if (!nodes.length) throw new Error('No representable clipboard content');
                    const slice = new Slice(
                      Fragment.fromArray(nodes),
                      nodes[0]?.type.name === 'paragraph' ? 1 : 0,
                      nodes.at(-1)?.type.name === 'paragraph' ? 1 : 0,
                    );
                    const transaction = view.state.tr.replaceSelection(slice);
                    if (!validateColumns(transaction.doc.toJSON())) throw new Error('Invalid nested columns');
                    view.dispatch(transaction.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
                  } catch {
                    view.dispatch(
                      view.state.tr
                        .insertText(plain)
                        .setMeta('paste', true)
                        .setMeta('uiEvent', 'paste')
                        .scrollIntoView(),
                    );
                  }
                  return true;
                }
                event.preventDefault();
                bridge.startFile(editor, file, 'image', 'paste', imageAnchor(view));
                return true;
              },
            },
          }),
        ];
      },
    });
  }
  startPicker(editor: Editor, kind: 'image' | 'attachment', slash?: { from: number; to: number }): void {
    const id = ++this.nextId;
    const position = imageAnchor(editor.view);
    const pendingSlash = slash && { ...slash, text: editor.state.doc.textBetween(slash.from, slash.to) };
    editor.view.dispatch(editor.state.tr.setMeta(key, { add: { id, position, kind, slash: pendingSlash } } satisfies Meta));
    this.emit('assetTransferStart', { requestId: id, kind, source: 'picker' });
  }
  isReplacing(editor: Editor, blockId: string): boolean {
    const entries = key.getState(editor.state);
    if (entries) {
      for (const item of entries.values()) {
        if (item.replacement?.blockId === blockId) return true;
      }
    }
    return false;
  }

  startImageReplacement(editor: Editor, position: number): void {
    if (editor.isDestroyed || !editor.isEditable || editor.view.composing || this.isComposing()) return;
    const node = editor.state.doc.nodeAt(position);
    if (node?.type.name !== 'assetImage' || this.isReplacing(editor, node.attrs.blockId)) return;
    const replacement = { blockId: node.attrs.blockId, assetId: node.attrs.assetId };
    const id = ++this.nextId;
    editor.view.dispatch(editor.state.tr.setMeta(key, { add: { id, position, kind: 'image', replacement } } satisfies Meta));
    this.emit('assetTransferStart', { requestId: id, kind: 'image', source: 'picker' });
  }

  private startFile(editor: Editor, file: File, kind: 'image' | 'auto', source: 'paste' | 'drop', position: number): void {
    const id = ++this.nextId;
    editor.view.dispatch(editor.state.tr.setMeta(key, { add: { id, position, kind } } satisfies Meta));
    this.emit('assetTransferStart', { requestId: id, kind, source, filename: file.name });
    if (file.size < 1 || file.size > 6 * 1024 * 1024) {
      this.emit('assetTransferReadFailed', { requestId: id, message: '文件须非空且不超过 6 MiB。' });
      return;
    }
    const session = this.getSession();
    const reader = new FileReader();
    reader.onload = () => {
      if (editor.isDestroyed || this.getSession() !== session || !key.getState(editor.state)?.has(id)) return;
      const bytes = typeof reader.result === 'string' ? reader.result.split(',')[1] : undefined;
      if (!bytes) { this.emit('assetTransferReadFailed', { requestId: id }); return; }
      this.emit('assetTransferData', { requestId: id, bytes, filename: file.name || '粘贴图片.png', mimeType: file.type || 'application/octet-stream' });
    };
    reader.onerror = () => {
      if (!editor.isDestroyed && this.getSession() === session && key.getState(editor.state)?.has(id))
        this.emit('assetTransferReadFailed', { requestId: id });
    };
    reader.readAsDataURL(file);
  }
  private copy(view: EditorView, event: ClipboardEvent, cut: boolean): boolean {
    if (
      !this.scope ||
      this.isComposing() ||
      view.composing ||
      (cut && !view.editable) ||
      view.state.selection.empty ||
      !event.clipboardData
    )
      return false;
    const serialized = view.serializeForClipboard(view.state.selection.content());
    const payload = JSON.stringify(payloadForSlice(serialized.slice, this.scope.workspaceId, this.scope.origin));
    event.clipboardData.clearData();
    event.clipboardData.setData('text/html', markedClipboardHtml(serialized.dom, payload));
    event.clipboardData.setData('text/plain', plainTextForSlice(serialized.slice, serialized.text));
    try {
      event.clipboardData.setData(INTERNAL_CLIPBOARD_MIME, payload);
    } catch {
      /* WebKit may only retain the HTML marker. */
    }
    event.preventDefault();
    if (cut) view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
    return true;
  }
  cancel(editor: Editor, id: number): void {
    if (key.getState(editor.state)?.has(id))
      editor.view.dispatch(editor.state.tr.setMeta(key, { remove: id } satisfies Meta));
  }
  uploading(editor: Editor, id: number): void {
    if (key.getState(editor.state)?.has(id))
      {
        const pending = key.getState(editor.state)?.get(id);
        const tr = editor.state.tr;
        if (pending?.slash && editor.state.doc.textBetween(pending.slash.from, pending.slash.to) === pending.slash.text)
          tr.delete(pending.slash.from, pending.slash.to);
        editor.view.dispatch(tr.setMeta(key, { uploading: id } satisfies Meta));
      }
  }
  failed(editor: Editor, id: number, message?: string): void {
    if (key.getState(editor.state)?.has(id))
      editor.view.dispatch(editor.state.tr.setMeta(key, { failed: { id, message } } satisfies Meta));
  }
  insert(
    editor: Editor,
    message: { requestId: number; assetId: string; filename: string; mimeType: string; size: number; image: boolean },
  ): void {
    const id = message.requestId;
    if (this.completed.has(id)) {
      this.emit('assetTransferInserted', { requestId: id });
      return;
    }
    const entry = key.getState(editor.state)?.get(id);
    if (!entry) {
      this.emit('assetTransferCancel', { requestId: id });
      return;
    }
    try {
      const attrs = {
        assetId: message.assetId,
        filename: message.filename,
        mimeType: message.mimeType,
        size: message.size,
      };
      const transaction = editor.state.tr;
      if (entry.replacement) {
        const current = transaction.doc.nodeAt(entry.position);
        if (!current || !matchesImage(current, entry.replacement)) {
          this.cancel(editor, id);
          return;
        }
        if (!message.image) throw new TypeError('Image replacement requires an image asset.');
        const operation = buildImageReplacement(current.toJSON(), {
          id: message.assetId,
          filename: message.filename,
          mimeType: message.mimeType,
          size: message.size,
        });
        if (operation.type !== 'updateBlockAttributes') throw new TypeError('Invalid image replacement.');
        closeHistory(transaction).setNodeMarkup(entry.position, undefined, {
          ...current.attrs,
          ...operation.attributes,
        });
      } else {
        const type = editor.schema.nodes[message.image ? 'assetImage' : 'attachment'];
        if (!type) throw new TypeError('Invalid asset block.');
        transaction.insert(entry.position, type.create({ blockId: createBlockId(), ...attrs }));
        transaction.setSelection(editor.state.selection.map(transaction.doc, transaction.mapping));
      }
      this.completed.add(id);
      editor.view.dispatch(transaction.setMeta(key, { remove: id } satisfies Meta));
      if (entry.replacement) editor.view.dispatch(closeHistory(editor.state.tr));
      this.emit('assetTransferInserted', { requestId: id });
    } catch {
      this.completed.delete(id);
      this.failed(editor, id);
    }
  }
}
