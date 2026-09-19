import { AssetImage, Attachment, buildImageReplacement, parseAssetBlockAttributes } from '@dontskb/editor';
import { closeHistory } from '@tiptap/pm/history';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { useEditorEditable } from '../editor/editability-context';
import { ZoomableImage } from '../media/image-viewer';
import type { AssetApi } from './asset-api';
import { useAssetContent, useProtectedImage } from './asset-content';
import { ImagePresentationFrame } from './image-controls';

export function formatAssetSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export const ImageReplacementServicesContext = createContext<{
  assetApi: AssetApi;
  onPending: (blockId: string, pending: boolean) => void;
} | null>(null);
export const ImageReplacementServicesProvider = ImageReplacementServicesContext.Provider;

export function AssetImageNodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const asset = parseAssetBlockAttributes(node.attrs);
  const editable = useEditorEditable(editor);
  const services = useContext(ImageReplacementServicesContext);
  const assets = useAssetContent();
  const active = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (active.current?.signal.aborted) {
      active.current = null;
      setBusy(false);
    }
    const cancel = () => {
      active.current?.abort();
      services?.onPending(asset.blockId, false);
    };
    const unsubscribe = assets.subscribe(event => {
      if (event === 'signed-out') {
        cancel();
        setBusy(false);
      }
    });
    return () => {
      cancel();
      unsubscribe();
    };
  }, [assets, services, asset.blockId]);
  const replace = async (file: File) => {
    if (!services || (active.current && !active.current.signal.aborted)) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    services.onPending(asset.blockId, true);
    try {
      const metadata = await services.assetApi.upload(file, controller.signal);
      controller.signal.throwIfAborted();
      if (editor.isDestroyed || !editor.isEditable) return;
      const position = getPos();
      if (typeof position !== 'number') return;
      const current = editor.state.doc.nodeAt(position);
      if (!current || current.type.name !== 'assetImage' || current.attrs.blockId !== asset.blockId) return;
      const operation = buildImageReplacement(current.toJSON(), metadata);
      if (operation.type !== 'updateBlockAttributes') return;
      editor.view.dispatch(
        closeHistory(editor.state.tr).setNodeMarkup(position, undefined, { ...current.attrs, ...operation.attributes }),
      );
      editor.view.dispatch(closeHistory(editor.state.tr));
    } catch {
      if (!controller.signal.aborted) setError('图片替换失败，原图保持不变。请重试。');
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
        services.onPending(asset.blockId, false);
      }
    }
  };
  const alt = asset.alt ?? '';
  const image = useProtectedImage(asset.assetId);
  return (
    <NodeViewWrapper
      as="figure"
      className="asset-image"
      data-blockid={asset.blockId}
      data-asset-id={asset.assetId}
      contentEditable={false}
      style={
        {
          '--media-width': `${asset.widthPercent ?? 100}%`,
          '--media-margin-left': asset.alignment === 'left' || !asset.alignment ? '0' : 'auto',
          '--media-margin-right': asset.alignment === 'right' ? '0' : 'auto',
        } as React.CSSProperties
      }
    >
      <ImagePresentationFrame
        actions={
          editable &&
          services && (
            <div className="asset-image-actions">
              <input
                ref={picker}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                aria-label="替换图片文件"
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void replace(file);
                }}
              />
              <button type="button" disabled={busy} onClick={() => picker.current?.click()}>
                {busy ? '正在替换…' : '替换图片'}
              </button>
              {error && <p role="alert">{error}</p>}
            </div>
          )
        }
        width={asset.widthPercent ?? 100}
        alignment={asset.alignment ?? 'left'}
        editable={
          editable && editor.extensionManager.extensions.some(extension => extension.name === 'imagePresentation')
        }
        onChange={attrs => {
          editor.view.dispatch(closeHistory(editor.state.tr));
          updateAttributes(attrs);
          editor.view.dispatch(closeHistory(editor.state.tr));
        }}
      >
        {image.url === undefined ? (
          image.error === undefined ? (
            <p className="block-feedback" role="status">
              正在加载图片…
            </p>
          ) : (
            <p className="block-feedback block-feedback-error" role="alert">
              {image.error}{' '}
              <button type="button" onClick={image.retry}>
                重试
              </button>
            </p>
          )
        ) : (
          <ZoomableImage
            onSelect={
              editable
                ? () => {
                    const pos = getPos();
                    if (typeof pos === 'number') editor.chain().focus().setNodeSelection(pos).run();
                  }
                : undefined
            }
            key={image.version}
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            src={image.url}
            onError={() => image.onError(image.version)}
            alt={alt.length > 0 ? alt : asset.filename}
          />
        )}
      </ImagePresentationFrame>

      {editable ? (
        <label className="asset-image-caption">
          <span className="sr-only">图片说明</span>
          <input
            type="text"
            aria-label="图片说明"
            value={alt}
            placeholder="添加图片说明…"
            onChange={event => updateAttributes({ alt: event.currentTarget.value })}
          />
        </label>
      ) : alt.length > 0 ? (
        <figcaption>{alt}</figcaption>
      ) : null}
    </NodeViewWrapper>
  );
}

export function AttachmentNodeView({ node }: NodeViewProps) {
  const asset = parseAssetBlockAttributes(node.attrs);
  const client = useAssetContent();
  const active = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const unsubscribe = client.subscribe(event => {
      if (event === 'signed-out') {
        active.current?.abort();
        setBusy(false);
      }
    });
    return () => {
      active.current?.abort();
      unsubscribe();
    };
  }, [client, asset.assetId]);
  const download = async () => {
    if (busy) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    try {
      const resource = await client.load(asset.assetId, controller.signal);
      if (controller.signal.aborted) {
        resource.release();
        return;
      }
      if (getPlatform().kind === 'desktop') {
        try {
          const { saveDesktopFile } = await import('../../platform/desktop');
          const blob = await globalThis
            .fetch(resource.url, { signal: controller.signal })
            .then(response => response.blob());
          controller.signal.throwIfAborted();
          await saveDesktopFile(blob, asset.filename);
        } finally {
          resource.release();
        }
        return;
      }
      const anchor = document.createElement('a');
      anchor.href = resource.url;
      anchor.download = asset.filename;
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        setTimeout(resource.release, 0);
      }
    } catch {
      if (!controller.signal.aborted) setError('下载失败，请重试。');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return (
    <NodeViewWrapper
      className="asset-attachment"
      data-blockid={asset.blockId}
      data-asset-id={asset.assetId}
      role="group"
      aria-label={`附件 ${asset.filename}`}
      contentEditable={false}
    >
      <span className="asset-attachment-copy">
        <strong>{asset.filename}</strong>
        <span>{formatAssetSize(asset.size)}</span>
      </span>
      <button type="button" disabled={busy} onClick={() => void download()} aria-label={`下载 ${asset.filename}`}>
        {busy ? '下载中…' : '下载'}
      </button>
      {error === null ? null : <span role="alert">{error}</span>}
    </NodeViewWrapper>
  );
}

const AssetImageWithNodeView = AssetImage.extend({
  renderHTML({ node }) {
    const { blockId, assetId, filename, alt } = parseAssetBlockAttributes(node.attrs);
    // ProseMirror may create this DOM before React attaches the node view.
    // A native src would bypass authenticated access and issue a naked GET.
    return [
      'img',
      { alt: alt ?? filename, 'data-blockid': blockId, 'data-asset-id': assetId, 'data-filename': filename },
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(AssetImageNodeView);
  },
});

const AttachmentWithNodeView = Attachment.extend({
  addNodeView() {
    return ReactNodeViewRenderer(AttachmentNodeView);
  },
});

export function createAssetNodeViewExtensions() {
  return [AssetImageWithNodeView, AttachmentWithNodeView];
}
