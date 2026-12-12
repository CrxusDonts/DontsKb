import { buildDiagramReplacement, Diagram, parseDiagramAttributes } from '@dontskb/editor';
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

type Emit = (type: string, fields?: Record<string, unknown>) => void;
type Preview = (container: HTMLElement, assetId: string, mime: string, alt: string) => () => void;
type Pending = {
  editor: Editor;
  getPos: () => number | undefined;
  blockId: string;
  sourceAssetId: string | null;
  previewAssetId: string | null;
  finished: () => void;
};

/** One native editing request is bound to an editor session and the old asset pair. */
export class DiagramBridge {
  private serial = 0;
  private pending = new Map<number, Pending>();
  constructor(
    private readonly emit: Emit,
    private readonly preview: Preview,
  ) {}

  reset(): void {
    for (const request of this.pending.values()) request.finished();
    this.pending.clear();
  }
  private request(
    editor: Editor,
    node: ProseMirrorNode,
    getPos: () => number | undefined,
    finished: () => void,
  ): number | undefined {
    if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return undefined;
    try {
      const attrs = parseDiagramAttributes(node.attrs);
      const position = getPos();
      const current = typeof position === 'number' ? editor.state.doc.nodeAt(position) : null;
      if (
        !current ||
        current.type.name !== 'diagram' ||
        current.attrs.blockId !== attrs.blockId ||
        current.attrs.sourceAssetId !== attrs.sourceAssetId ||
        current.attrs.previewAssetId !== attrs.previewAssetId
      )
        return undefined;
      const requestId = ++this.serial;
      this.pending.set(requestId, {
        editor,
        getPos,
        blockId: attrs.blockId,
        sourceAssetId: attrs.sourceAssetId,
        previewAssetId: attrs.previewAssetId,
        finished,
      });
      queueMicrotask(() => {
        if (this.pending.has(requestId))
          this.emit('editDiagram', {
            requestId,
            blockId: attrs.blockId,
            sourceAssetId: attrs.sourceAssetId,
            previewAssetId: attrs.previewAssetId,
          });
      });
      return requestId;
    } catch {
      return undefined;
    }
  }
  cancel(requestId: unknown): void {
    if (typeof requestId !== 'number' || !Number.isSafeInteger(requestId)) return;
    const request = this.pending.get(requestId);
    if (request) {
      this.pending.delete(requestId);
      request.finished();
    }
  }
  apply(message: { requestId?: unknown; blockId?: unknown; sourceAssetId?: unknown; previewAssetId?: unknown }): void {
    const requestId = message.requestId;
    if (typeof requestId !== 'number' || !Number.isSafeInteger(requestId)) return;
    const request = this.pending.get(requestId);
    this.pending.delete(requestId);
    let ok = false;
    let reason: 'stale' | 'invalid' | undefined;
    if (!request) {
      reason = 'stale';
    } else {
      try {
        const { editor, getPos } = request;
        const position = getPos();
        const current = !editor.isDestroyed && typeof position === 'number' ? editor.state.doc.nodeAt(position) : null;
        if (
          !editor.isEditable ||
          editor.view.composing ||
          !current ||
          current.type.name !== 'diagram' ||
          current.attrs.blockId !== request.blockId ||
          message.blockId !== request.blockId ||
          current.attrs.sourceAssetId !== request.sourceAssetId ||
          current.attrs.previewAssetId !== request.previewAssetId
        ) {
          reason = 'stale';
        } else if (typeof message.sourceAssetId !== 'string' || typeof message.previewAssetId !== 'string') {
          reason = 'invalid';
        } else {
          const replacement = buildDiagramReplacement(
            current.toJSON(),
            { id: message.sourceAssetId, mimeType: 'text/plain' },
            { id: message.previewAssetId, mimeType: 'image/png' },
          );
          if (replacement.type !== 'updateBlockAttributes' || replacement.blockId !== request.blockId)
            throw new Error('invalid replacement');
          editor.view.dispatch(
            closeHistory(editor.state.tr).setNodeMarkup(position!, undefined, {
              ...current.attrs,
              ...replacement.attributes,
            }),
          );
          editor.view.dispatch(closeHistory(editor.state.tr));
          ok = true;
        }
      } catch {
        reason = 'invalid';
      }
      request.finished();
    }
    this.emit('diagramUpdated', { requestId, ok, ...(reason ? { reason } : {}) });
  }

  extension() {
    const bridge = this;
    return Diagram.extend({
      addNodeView() {
        return ({ node: initial, editor, getPos }) => {
          let node = initial;
          let disposed = false;
          let pendingId: number | undefined;
          let releasePreview: (() => void) | undefined;
          let shownPreview: string | null | undefined;
          const dom = document.createElement('figure');
          dom.className = 'native-diagram';
          dom.contentEditable = 'false';
          const toolbar = document.createElement('div');
          toolbar.className = 'native-diagram-toolbar';
          const title = document.createElement('strong');
          const edit = document.createElement('button');
          edit.type = 'button';
          toolbar.append(title, edit);
          const canvas = document.createElement('div');
          canvas.className = 'native-diagram-canvas';
          dom.append(toolbar, canvas);
          const open = () => {
            if (disposed || pendingId !== undefined) return;
            pendingId = bridge.request(editor, node, getPos, () => {
              pendingId = undefined;
              if (!disposed) refresh();
            });
            refresh();
          };
          edit.addEventListener('click', open);
          canvas.addEventListener('dblclick', open);
          function refresh(): void {
            const attrs = node.attrs;
            dom.dataset.blockid = String(attrs.blockId ?? '');
            title.textContent = attrs.title || 'Draw.io 图表';
            edit.hidden = !editor.isEditable;
            edit.disabled = pendingId !== undefined;
            edit.textContent = pendingId !== undefined ? '正在编辑…' : attrs.sourceAssetId ? '编辑' : '创建';
            edit.setAttribute('aria-label', attrs.sourceAssetId ? '在内嵌画板中编辑' : '创建图表');
            const width = Number(attrs.widthPercent);
            dom.style.width = Number.isFinite(width) && width >= 20 && width <= 100 ? `${width}%` : '100%';
            dom.style.marginLeft = attrs.alignment === 'center' || attrs.alignment === 'right' ? 'auto' : '';
            dom.style.marginRight = attrs.alignment === 'center' ? 'auto' : '';
            const height = attrs.blockHeight;
            canvas.style.height = typeof height === 'number' && height >= 160 && height <= 1600 ? `${height}px` : '';
            const nextPreview = typeof attrs.previewAssetId === 'string' ? attrs.previewAssetId : null;
            if (shownPreview === nextPreview) return;
            releasePreview?.();
            releasePreview = undefined;
            shownPreview = nextPreview;
            canvas.replaceChildren();
            if (nextPreview) {
              const label = document.createElement('span');
              label.className = 'native-diagram-placeholder';
              label.textContent = '图表预览正在加载或不可用';
              canvas.append(label);
              releasePreview = bridge.preview(canvas, nextPreview, 'image/png', String(attrs.title || '图表'));
            } else {
              const label = document.createElement('div');
              label.className = 'native-diagram-placeholder';
              label.textContent = '尚未创建图表';
              canvas.append(label);
            }
          }
          const updateEditable = () => {
            if (!disposed) refresh();
          };
          editor.on('update', updateEditable);
          refresh();
          return {
            dom,
            update(next: ProseMirrorNode) {
              if (next.type !== node.type) return false;
              node = next;
              refresh();
              return true;
            },
            stopEvent: (event: Event) =>
              event.type === 'dblclick' || (event.target instanceof Element && !!event.target.closest('button')),
            ignoreMutation: () => true,
            destroy() {
              disposed = true;
              releasePreview?.();
              if (pendingId !== undefined) bridge.cancel(pendingId);
              editor.off('update', updateEditable);
            },
          };
        };
      },
    });
  }
}
