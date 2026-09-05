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

function assetContentUrl(assetId: string): string {
  return `/api/v1/assets/${assetId}/content`;
}

export function formatAssetSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function AssetImageNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const asset = parseAssetBlockAttributes(node.attrs);
  const alt = asset.alt ?? '';
  return (
    <NodeViewWrapper
      as="figure"
      className="asset-image"
      data-blockid={asset.blockId}
      data-asset-id={asset.assetId}
      contentEditable={false}
    >
      <img
        src={assetContentUrl(asset.assetId)}
        alt={alt.length > 0 ? alt : asset.filename}
        draggable={false}
      />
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
      <a
        href={assetContentUrl(asset.assetId)}
        download={asset.filename}
        aria-label={`下载 ${asset.filename}`}
      >
        下载
      </a>
    </NodeViewWrapper>
  );
}

const AssetImageWithNodeView = AssetImage.extend({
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
