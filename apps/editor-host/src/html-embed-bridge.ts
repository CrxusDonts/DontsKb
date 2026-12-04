import { HtmlEmbed, parseHtmlEmbedAttributes } from '@dontskb/editor';
import { type Editor, Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, type Transaction } from '@tiptap/pm/state';
import {
  captureInsertionTarget,
  type EditorInsertionTarget,
  insertHtmlAtTarget,
  mapInsertionTarget,
} from '@dontskb/editor';
import { MAX_HTML_SIZE_BYTES } from '@dontskb/editor/browser/html-input';

import { InlineHtmlPreviews } from './inline-html-preview';

type Emit = (type: string, fields?: Record<string, unknown>) => void;
type Pending =
  | { mode: 'insert'; requestId: number; target: EditorInsertionTarget }
  | { mode: 'edit'; requestId: number; node: ProseMirrorNode; position: () => number | undefined };

export class HtmlEmbedBridge {
  private nextId = 0;
  private pending: Pending | undefined;
  private completed: number | undefined;

  readonly inline: InlineHtmlPreviews;

  constructor(
    private readonly emit: Emit,
    private readonly isComposing: () => boolean,
  ) {
    this.inline = new InlineHtmlPreviews(emit);
  }

  reset() {
    this.pending = undefined;
    this.completed = undefined;
  }

  map(transaction: Transaction) {
    if (this.pending?.mode === 'insert') mapInsertionTarget(this.pending.target, transaction);
  }

  cancel(requestId: unknown) {
    if (this.pending?.requestId === requestId) this.pending = undefined;
  }

  open(editor: Editor, choices: { slash?: { from: number; to: number }; position?: number; file?: File } = {}) {
    if (!editor.isEditable || editor.isDestroyed || this.pending || this.isComposing()) return;
    try {
      const file = choices.file;
      if (file && (file.size === 0 || file.size > MAX_HTML_SIZE_BYTES)) {
        this.emit('htmlError', { message: '请选择不超过 5 MiB 的非空 HTML 文件。' });
        return;
      }
      const target = captureInsertionTarget(editor, choices.slash, choices.position);
      const requestId = ++this.nextId;
      this.pending = { mode: 'insert', requestId, target };
      if (!file) {
        this.emit('htmlOpen', { mode: 'insert', requestId });
        return;
      }
      const reader = new FileReader();
      const fail = () => {
        if (this.pending?.requestId !== requestId) return;
        this.reset();
        this.emit('htmlError', { message: '无法读取 HTML 文件，请重试。' });
      };
      reader.onload = () => {
        if (this.pending?.requestId !== requestId || editor.isDestroyed) return;
        const bytes = typeof reader.result === 'string' ? reader.result.split(',')[1] : undefined;
        if (bytes) this.emit('htmlOpen', { mode: 'insert', requestId, filename: file.name, bytes });
        else fail();
      };
      reader.onerror = fail;
      reader.readAsDataURL(file);
    } catch {
      this.reset();
      this.emit('htmlError', { message: '无法确定插入位置，请先在正文选择位置。' });
    }
  }

  apply(editor: Editor, requestId: number, raw: unknown) {
    const pending = this.pending;
    if (requestId === this.completed) {
      this.emit('htmlApplied', { requestId, ok: true });
      return;
    }
    let reason: 'stale' | 'invalid' | undefined;
    if (!pending || requestId !== pending.requestId || editor.isDestroyed || !editor.isEditable || this.isComposing()) {
      this.emit('htmlApplied', { requestId, ok: false, reason: 'stale' });
      return;
    }
    let attributes: ReturnType<typeof parseHtmlEmbedAttributes>;
    try {
      attributes = parseHtmlEmbedAttributes(raw);
    } catch {
      this.emit('htmlApplied', { requestId, ok: false, reason: 'invalid' });
      return;
    }
    try {
      if (pending.mode === 'insert') {
        insertHtmlAtTarget(editor, pending.target, attributes);
      } else {
        const pos = pending.position();
        const current = typeof pos === 'number' ? editor.state.doc.nodeAt(pos) : null;
        if (!current || !current.eq(pending.node) || attributes.blockId !== current.attrs.blockId) {
          this.emit('htmlApplied', { requestId, ok: false, reason: 'stale' });
          return;
        }
        editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(pos!, undefined, attributes));
      }
      editor.view.dispatch(closeHistory(editor.state.tr));
      this.pending = undefined;
      this.completed = requestId;
    } catch {
      reason = pending.mode === 'insert' ? 'stale' : 'invalid';
    }
    this.emit('htmlApplied', { requestId, ok: !reason, reason });
  }

  dropExtension() {
    const bridge = this;
    return Extension.create({
      name: 'nativeHtmlDrop',
      addProseMirrorPlugins() {
        const editor = this.editor;
        return [
          new Plugin({
            props: {
              handleDrop(view, event, _slice, moved) {
                if (moved || !editor.isEditable || view.composing || bridge.isComposing()) return false;
                const file = event.dataTransfer?.files[0];
                if (!file || (!/\.html?$/i.test(file.name) && file.type !== 'text/html')) return false;
                event.preventDefault();
                const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
                bridge.open(editor, { file, position });
                return true;
              },
            },
          }),
        ];
      },
    });
  }

  nodeExtension() {
    const bridge = this;
    return HtmlEmbed.extend({
      addNodeView() {
        return ({ node: initial, editor, getPos }) => {
          let node = initial;
          const dom = document.createElement('figure');
          dom.className = 'html-card';
          dom.contentEditable = 'false';
          const header = document.createElement('div');
          header.className = 'html-card-header';
          const label = document.createElement('strong');
          const actions = document.createElement('div');
          actions.className = 'html-card-actions';
          const detail = document.createElement('div');
          detail.className = 'html-card-detail';
          const button = (text: string, click: () => void) => {
            const element = document.createElement('button');
            element.type = 'button';
            element.textContent = text;
            element.addEventListener('click', click);
            actions.append(element);
            return element;
          };
          const preview = button('放大预览', () =>
            bridge.emit('previewHtml', {
              assetId: node.attrs.assetId,
              title: node.attrs.title,
              height: node.attrs.height,
              externalResources: node.attrs.externalResources,
            }),
          );
          const edit = button('编辑 HTML', () => {
            if (!editor.isEditable || editor.isDestroyed || bridge.pending || bridge.isComposing()) return;
            const requestId = ++bridge.nextId;
            bridge.pending = { mode: 'edit', requestId, node, position: getPos };
            bridge.emit('htmlOpen', { mode: 'edit', requestId, initial: node.attrs });
          });
          button('查看 HTML 源码', () =>
            bridge.emit('viewHtmlSource', {
              assetId: node.attrs.assetId,
              title: node.attrs.title,
            }),
          );
          button('下载', () =>
            bridge.emit('assetDownload', { assetId: node.attrs.assetId, filename: node.attrs.filename }),
          );
          header.append(label, actions);
          const viewport = document.createElement('div');
          viewport.className = 'html-card-viewport';
          dom.append(header, viewport, detail);
          let measuredHeight: number | undefined;
          let lastAssetId: string | undefined = node.attrs.assetId;
          const inline = bridge.inline.attach(viewport, () => ({
            assetId: node.attrs.assetId,
            title: node.attrs.title,
            externalResources: node.attrs.externalResources,
            autoHeight: node.attrs.blockHeight == null,
            onMetrics: metrics => {
              const nextHeight = metrics.scaledHeight ?? metrics.height;
              if (measuredHeight === nextHeight) return;
              measuredHeight = nextHeight;
              if (node.attrs.blockHeight == null) viewport.style.height = `${nextHeight}px`;
            },
          }));

          function refresh() {
            const { blockId, title, filename, caption, widthPercent, alignment, assetId, externalResources } =
              node.attrs;
            if (lastAssetId !== assetId) {
              lastAssetId = assetId;
              measuredHeight = undefined;
            }
            dom.dataset.blockid = blockId;
            dom.style.width = `${widthPercent ?? 100}%`;
            dom.style.marginLeft = alignment === 'center' || alignment === 'right' ? 'auto' : '';
            dom.style.marginRight = alignment === 'center' ? 'auto' : '';
            label.textContent = title || filename || 'HTML';
            detail.textContent = [caption, filename, externalResources ? '允许外部静态资源' : '离线预览']
              .filter(Boolean)
              .join(' · ');
            preview.disabled = !assetId;
            edit.hidden = !editor.isEditable;
            viewport.style.height = `${node.attrs.blockHeight ?? measuredHeight ?? node.attrs.height}px`;
            inline.refresh();
          }
          refresh();
          editor.on('update', refresh);
          return {
            dom,
            update(next: ProseMirrorNode) {
              if (next.type !== node.type) return false;
              node = next;
              refresh();
              return true;
            },
            stopEvent: (event: Event) => event.target instanceof Element && !!event.target.closest('button'),
            ignoreMutation: () => true,
            destroy: () => {
              editor.off('update', refresh);
              inline.destroy();
            },
          };
        };
      },
    });
  }
}
