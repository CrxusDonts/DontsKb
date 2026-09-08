import {
  AssetImage,
  Attachment,
  parseAssetBlockAttributes,
} from '@dontskb/editor';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { closeHistory } from '@tiptap/pm/history';
import { ImagePresentationFrame } from './image-controls';
import { ZoomableImage } from '../media/image-viewer';
import { useAssetContent, useProtectedImage } from './asset-content';

export function formatAssetSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function AssetImageNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const asset = parseAssetBlockAttributes(node.attrs);
  const alt = asset.alt ?? '';
  const image = useProtectedImage(asset.assetId);
  return (
    <NodeViewWrapper
      as="figure"
      className="asset-image"
      data-blockid={asset.blockId}
      data-asset-id={asset.assetId}
      contentEditable={false}
    >
      <ImagePresentationFrame width={asset.widthPercent ?? 100} alignment={asset.alignment ?? 'left'}
        editable={editor.isEditable && editor.extensionManager.extensions.some(extension => extension.name === 'imagePresentation')}
        onChange={attrs => {
          editor.view.dispatch(closeHistory(editor.state.tr));
          updateAttributes(attrs);
          editor.view.dispatch(closeHistory(editor.state.tr));
        }}>
      {image.url === undefined ? image.error === undefined ? <p className="block-feedback" role="status">正在加载图片…</p> : (
        <p className="block-feedback block-feedback-error" role="alert">{image.error} <button type="button" onClick={image.retry}>重试</button></p>
      ) : <ZoomableImage
        key={image.version}
        crossOrigin="anonymous"
        referrerPolicy="no-referrer"
        src={image.url}
        onError={() => image.onError(image.version)}
        alt={alt.length > 0 ? alt : asset.filename}
      />}
      </ImagePresentationFrame>
      {editor.isEditable ? (
        <label className="asset-image-caption">
          <span className="sr-only">图片说明</span>
          <input
            type="text"
            aria-label="图片说明"
            value={alt}
            placeholder="添加图片说明…"
            onChange={(event) => updateAttributes({ alt: event.currentTarget.value })}
          />
        </label>
      ) : alt.length > 0 ? <figcaption>{alt}</figcaption> : null}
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
    const unsubscribe = client.subscribe((event) => {
      if (event === 'signed-out') { active.current?.abort(); setBusy(false); }
    });
    return () => { active.current?.abort(); unsubscribe(); };
  }, [client, asset.assetId]);
  const download = async () => {
    if (busy) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    try {
      const resource = await client.load(asset.assetId, controller.signal);
      if (controller.signal.aborted) { resource.release(); return; }
      const anchor = document.createElement('a');
      anchor.href = resource.url;
      anchor.download = asset.filename;
      document.body.append(anchor);
      try { anchor.click(); } finally {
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
      <button
        type="button"
        disabled={busy}
        onClick={() => void download()}
        aria-label={`下载 ${asset.filename}`}
      >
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
    return ['img', { alt: alt ?? filename, 'data-blockid': blockId, 'data-asset-id': assetId, 'data-filename': filename }];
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
