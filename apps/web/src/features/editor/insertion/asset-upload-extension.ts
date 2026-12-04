import { createBlockId } from '@dontskb/editor';
import { Decoration, type Editor, Extension } from '@tiptap/react';

import type { AssetMetadata } from '../../assets/asset-api';
import {
  type AssetUploadController,
  type AssetUploadKind,
  type AssetUploadSnapshot,
} from '../../assets/asset-upload-controller';

const extensionName = 'assetUploadPlaceholders';

interface AssetUploadStorage {
  positions: Map<string, number>;
  unsubscribe: (() => void) | null;
}

declare module '@tiptap/react' {
  interface Storage {
    assetUploadPlaceholders: AssetUploadStorage;
  }
}

function ensureSubscribed(editor: Editor, controller: AssetUploadController, storage: AssetUploadStorage): void {
  storage.unsubscribe ??= controller.subscribe(() => {
    if (!editor.isDestroyed) {
      editor.commands.updateDecorations(extensionName);
    }
  });
}

function uploadStorage(editor: Editor): AssetUploadStorage {
  return editor.storage.assetUploadPlaceholders;
}

function topLevelBoundary(editor: Editor, requestedPosition?: number): number {
  const position = Math.max(
    0,
    Math.min(requestedPosition ?? editor.state.selection.from, editor.state.doc.content.size),
  );
  const resolved = editor.state.doc.resolve(position);
  return resolved.depth === 0 ? position : resolved.before(1);
}

function uploadStatusLabel(upload: AssetUploadSnapshot): string {
  return upload.kind === 'image' ? '图片上传状态' : '附件上传状态';
}

function renderUploadPlaceholder(
  editor: Editor,
  controller: AssetUploadController,
  upload: AssetUploadSnapshot,
): HTMLElement {
  const element = document.createElement('section');
  element.className = `asset-upload-placeholder flex items-center gap-3 w-[min(100%,42rem)] min-h-14 my-3 rounded-kb-control border border-solid bg-kb-subtle p-3 text-kb-fg shadow-kb-card ${upload.status === 'failed' ? 'asset-upload-failed border-kb-danger' : 'asset-upload-uploading border-kb-line'}`;
  element.setAttribute('role', 'status');
  element.setAttribute('aria-label', uploadStatusLabel(upload));
  element.dataset.uploadId = upload.id;

  if (upload.previewUrl !== undefined) {
    const preview = document.createElement('img');
    preview.className = 'asset-upload-preview size-14 shrink-0 rounded-md object-cover';
    preview.src = upload.previewUrl;
    preview.alt = '';
    element.append(preview);
  }

  const copy = document.createElement('div');
  copy.className =
    'asset-upload-copy grid min-w-0 flex-auto gap-0.5 [&_strong]:truncate [&_span]:text-xs [&_span]:text-kb-fg-muted';
  const filename = document.createElement('strong');
  filename.textContent = upload.file.name;
  const status = document.createElement('span');
  status.textContent = upload.status === 'uploading' ? '上传中…' : (upload.error ?? '上传失败');
  copy.append(filename, status);
  element.append(copy);

  const actions = document.createElement('div');
  actions.className =
    'asset-upload-actions flex shrink-0 gap-1 [&_button]:cursor-pointer [&_button]:rounded-kb-control [&_button]:border [&_button]:border-solid [&_button]:border-kb-line [&_button]:bg-kb-surface [&_button]:px-2 [&_button]:py-1 [&_button]:text-[13px] [&_button]:text-kb-fg-muted [&_button:hover]:bg-kb-tint [&_button:hover]:text-kb-tint-fg';
  if (upload.status === 'failed') {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.setAttribute('aria-label', '重试上传');
    retry.textContent = '重试';
    retry.addEventListener('click', () => retryAssetUpload(editor, controller, upload.id));
    actions.append(retry);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.setAttribute('aria-label', '移除上传');
  remove.textContent = '移除';
  remove.addEventListener('click', () => removeAssetUpload(editor, controller, upload.id));
  actions.append(remove);
  element.append(actions);
  return element;
}

function insertUploadedAsset(
  editor: Editor,
  controller: AssetUploadController,
  uploadId: string,
  asset: AssetMetadata,
): void {
  const storage = uploadStorage(editor);
  const position = storage.positions.get(uploadId);
  storage.positions.delete(uploadId);
  if (position === undefined || editor.isDestroyed) {
    return;
  }
  const upload = controller.get(uploadId);
  if (upload === undefined) {
    return;
  }
  const type = upload.kind === 'image' ? 'assetImage' : 'attachment';
  const nodeType = editor.schema.nodes[type];
  if (nodeType === undefined) {
    return;
  }
  const node = nodeType.create({
    blockId: createBlockId(),
    assetId: asset.id,
    filename: asset.filename,
    mimeType: asset.mimeType,
    size: asset.size,
    alt: upload.kind === 'image' ? '' : null,
  });
  const transaction = editor.state.tr.insert(position, node);
  transaction.setSelection(editor.state.selection.map(transaction.doc, transaction.mapping));
  editor.view.dispatch(transaction);
}

export function createAssetUploadExtension(controller: AssetUploadController): Extension {
  return Extension.create<Record<string, never>, AssetUploadStorage>({
    name: extensionName,

    addStorage() {
      return { positions: new Map(), unsubscribe: null };
    },

    onCreate() {
      ensureSubscribed(this.editor, controller, this.storage);
    },

    onDestroy() {
      this.storage.unsubscribe?.();
      this.storage.unsubscribe = null;
    },

    onTransaction({ transaction, appendedTransactions }) {
      for (const [id, position] of this.storage.positions) {
        let mappedPosition = position;
        let deleted = false;
        for (const currentTransaction of [transaction, ...appendedTransactions]) {
          const result = currentTransaction.mapping.mapResult(mappedPosition, -1);
          mappedPosition = result.pos;
          deleted ||= result.deleted;
        }
        if (deleted) {
          this.storage.positions.delete(id);
          controller.remove(id);
        } else {
          this.storage.positions.set(id, mappedPosition);
        }
      }
    },

    addDecorations() {
      return {
        update: 'manual',
        create: () =>
          [...this.storage.positions.entries()].flatMap(([id, position]) => {
            const upload = controller.get(id);
            if (upload === undefined) {
              return [];
            }
            return [
              Decoration.Widget(position, () => renderUploadPlaceholder(this.editor, controller, upload), {
                key: `${id}-${upload.status}-${upload.attempt}`,
                side: -1,
                stopEvent: () => true,
              }),
            ];
          }),
      };
    },
  });
}

export function startAssetUpload(
  editor: Editor,
  controller: AssetUploadController,
  file: File,
  kind: AssetUploadKind,
  position?: number,
): string {
  const anchor = topLevelBoundary(editor, position);
  ensureSubscribed(editor, controller, uploadStorage(editor));
  const id = controller.start(file, kind, (uploadId, asset) => {
    insertUploadedAsset(editor, controller, uploadId, asset);
  });
  uploadStorage(editor).positions.set(id, anchor);
  editor.commands.updateDecorations(extensionName);
  return id;
}

export function retryAssetUpload(editor: Editor, controller: AssetUploadController, id: string): boolean {
  const retried = controller.retry(id);
  if (retried) editor.commands.updateDecorations(extensionName);
  return retried;
}

export function removeAssetUpload(editor: Editor, controller: AssetUploadController, id: string): boolean {
  uploadStorage(editor).positions.delete(id);
  const removed = controller.remove(id);
  editor.commands.updateDecorations(extensionName);
  return removed;
}
