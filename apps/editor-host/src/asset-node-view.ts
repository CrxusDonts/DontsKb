import { AssetImage, Attachment } from '@dontskb/editor';
import { closeHistory } from '@tiptap/pm/history';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { clampHeight, clampWidth, createImageResize } from './image-resize';
import { createNativeSelect } from './native-select';

type Preview = (container: HTMLElement, assetId: string, mime: string, alt: () => string) => () => void;
type Emit = (type: string, fields?: Record<string, unknown>) => void;
function button(text: string, label: string): HTMLButtonElement {
  const result = document.createElement('button');
  result.type = 'button';
  result.textContent = text;
  result.setAttribute('aria-label', label);
  return result;
}
function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function createNativeAssets(
  preview: Preview,
  emit: Emit,
  replacements: {
    startImageReplacement(editor: Editor, position: number): void;
    isReplacing(editor: Editor, blockId: string): boolean;
  },
) {
  const editabilityListeners = new Set<() => void>();
  const image = AssetImage.extend({
    // Never use a native src for protected content while constructing a node view.
    renderHTML({ node }) {
      return ['img', { alt: node.attrs.alt || node.attrs.filename, 'data-asset-id': node.attrs.assetId }];
    },
    addNodeView() {
      return ({ node: initial, editor, getPos }) => {
        let node = initial;
        let release: (() => void) | undefined;
        let shownAsset = '';
        let disposed = false;
        const dom = document.createElement('figure');
        dom.className = 'native-asset-image';
        dom.contentEditable = 'false';
        const frame = document.createElement('div');
        frame.className = 'native-asset-image-frame';
        const viewport = document.createElement('div');
        viewport.className = 'native-asset-image-viewport';
        const hint = document.createElement('span');
        hint.textContent = '正在加载图片…';
        viewport.append(hint);
        const metadata = document.createElement('div');
        metadata.className = 'native-asset-metadata';
        const toolbar = document.createElement('div');
        toolbar.className = 'native-asset-controls';
        toolbar.setAttribute('role', 'group');
        toolbar.setAttribute('aria-label', '图片尺寸与对齐');
        const width = document.createElement('input');
        width.type = 'number';
        width.min = '20';
        width.max = '100';
        width.step = '5';
        width.setAttribute('aria-label', '图片宽度百分比');
        const height = document.createElement('input');
        height.type = 'number';
        height.min = '160';
        height.max = '1600';
        height.step = '20';
        height.placeholder = '自动';
        height.setAttribute('aria-label', '图片块高度');
        const alignOptions = [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ] as const;
        const alignSelect = createNativeSelect({
          ariaLabel: '图片对齐',
          className: 'native-asset-select',
          onChange: nextValue => {
            if (['left', 'center', 'right'].includes(nextValue)) commit({ alignment: nextValue });
          },
        });
        alignSelect.setOptions(alignOptions, node.attrs.alignment ?? 'left');
        const alt = document.createElement('input');
        alt.type = 'text';
        alt.placeholder = '描述图片内容';
        alt.setAttribute('aria-label', '图片替代文字');
        const reset = button('自动高度', '恢复自动高度');
        const zoom = button('放大', '放大查看图片');
        const replace = button('替换图片', '替换图片');
        replace.addEventListener('click', () => {
          const position = getPos();
          if (typeof position === 'number') replacements.startImageReplacement(editor, position);
        });
        toolbar.append('宽度', width, '%', '对齐', alignSelect.trigger, '高度', height, reset, alt, replace);
        frame.append(viewport, zoom);
        dom.append(frame, metadata, toolbar);
        const commit = (attrs: Record<string, unknown>) => {
          if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return;
          const pos = getPos();
          const current = typeof pos === 'number' ? editor.state.doc.nodeAt(pos) : null;
          if (
            !current ||
            current.type.name !== 'assetImage' ||
            current.attrs.blockId !== node.attrs.blockId ||
            current.attrs.assetId !== node.attrs.assetId
          )
            return;
          if (Object.entries(attrs).every(([key, value]) => current.attrs[key] === value)) return;
          editor.view.dispatch(
            closeHistory(editor.state.tr).setNodeMarkup(pos!, undefined, { ...current.attrs, ...attrs }),
          );
          editor.view.dispatch(closeHistory(editor.state.tr));
        };
        const resize = createImageResize(
          dom,
          frame,
          viewport,
          () => ({
            blockId: node.attrs.blockId,
            assetId: node.attrs.assetId,
            widthPercent: node.attrs.widthPercent ?? 100,
            blockHeight: node.attrs.blockHeight ?? null,
            alignment: node.attrs.alignment ?? 'left',
            editable: editor.isEditable && !editor.view.composing,
          }),
          commit,
        );
        width.addEventListener('change', () => {
          if (Number.isFinite(width.valueAsNumber)) commit({ widthPercent: clampWidth(width.valueAsNumber) });
        });
        height.addEventListener('change', () =>
          commit({ blockHeight: Number.isFinite(height.valueAsNumber) ? clampHeight(height.valueAsNumber) : null }),
        );
        alt.addEventListener('change', () => commit({ alt: alt.value || null }));
        reset.addEventListener('click', () => commit({ blockHeight: null }));
        const showZoom = () => {
          const src = viewport.querySelector('img')?.src;
          if (!src) return;
          const dialog = document.createElement('dialog');
          dialog.className = 'native-image-zoom';
          dialog.setAttribute('aria-label', '图片预览');
          const enlarged = document.createElement('img');
          enlarged.src = src;
          enlarged.alt = node.attrs.alt || node.attrs.filename;
          const close = button('关闭', '关闭图片预览');
          close.addEventListener('click', () => dialog.close());
          dialog.addEventListener('close', () => dialog.remove(), { once: true });
          dialog.append(close, enlarged);
          document.body.append(dialog);
          dialog.showModal();
          close.focus();
        };
        zoom.addEventListener('click', showZoom);
        viewport.addEventListener('dblclick', showZoom);
        function refresh() {
          const attrs = node.attrs;
          dom.dataset.blockid = attrs.blockId;
          dom.dataset.assetId = attrs.assetId;
          resize.sync();
          frame.style.marginLeft = attrs.alignment === 'center' || attrs.alignment === 'right' ? 'auto' : '';
          frame.style.marginRight = attrs.alignment === 'center' ? 'auto' : '';
          width.value = String(attrs.widthPercent ?? 100);
          height.value = attrs.blockHeight == null ? '' : String(attrs.blockHeight);
          alignSelect.setValue(attrs.alignment ?? 'left');
          if (document.activeElement !== alt) alt.value = attrs.alt ?? '';
          toolbar.hidden = !editor.isEditable;
          if (toolbar.hidden) alignSelect.close(false);
          metadata.textContent = `${attrs.filename} · ${size(attrs.size)} · ${attrs.mimeType}`;
          const imageElement = viewport.querySelector('img');
          if (imageElement) imageElement.alt = attrs.alt || attrs.filename;
          if (shownAsset !== attrs.assetId) {
            shownAsset = attrs.assetId;
            release?.();
            viewport.replaceChildren(hint);
            release = preview(viewport, attrs.assetId, attrs.mimeType, () => node.attrs.alt || node.attrs.filename);
          }
        }
        const updateReplacement = () => {
          replace.disabled = replacements.isReplacing(editor, node.attrs.blockId);
          replace.setAttribute('aria-busy', String(replace.disabled));
        };
        const updateEditable = () => {
          if (!disposed) refresh();
        };
        editabilityListeners.add(updateEditable);
        editor.on('transaction', updateReplacement);
        refresh();
        updateReplacement();
        return {
          dom,
          update(next: ProseMirrorNode) {
            if (next.type !== node.type) return false;
            node = next;
            refresh();
            return true;
          },
          stopEvent: (event: Event) =>
            event.target instanceof Element && !!event.target.closest('button,input,select,dialog,.native-select-menu'),
          ignoreMutation: () => true,
          destroy() {
            disposed = true;
            alignSelect.destroy();
            resize.cancel();
            release?.();
            editabilityListeners.delete(updateEditable);
            editor.off('transaction', updateReplacement);
          },
        };
      };
    },
  });
  const attachment = Attachment.extend({
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('div');
        dom.className = 'native-attachment';
        dom.contentEditable = 'false';
        dom.setAttribute('role', 'group');
        const icon = document.createElement('span');
        icon.className = 'native-attachment-icon';
        icon.textContent = '▤';
        const copy = document.createElement('span');
        copy.className = 'native-attachment-copy';
        const filename = document.createElement('strong');
        filename.textContent = node.attrs.filename;
        const details = document.createElement('small');
        details.textContent = `${size(node.attrs.size)} · ${node.attrs.mimeType}`;
        copy.append(filename, details);
        const download = button('下载', `下载 ${node.attrs.filename}`);
        download.addEventListener('click', () =>
          emit('assetDownload', { assetId: node.attrs.assetId, filename: node.attrs.filename }),
        );
        dom.dataset.blockid = node.attrs.blockId;
        dom.dataset.assetId = node.attrs.assetId;
        dom.setAttribute('aria-label', `附件 ${node.attrs.filename}`);
        dom.append(icon, copy, download);
        return { dom, stopEvent: (event: Event) => event.target === download, ignoreMutation: () => true };
      };
    },
  });
  return {
    image,
    attachment,
    syncEditability() {
      for (const refresh of editabilityListeners) refresh();
    },
  };
}
