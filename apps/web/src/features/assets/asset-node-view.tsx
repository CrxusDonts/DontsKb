import { AssetImage, Attachment, buildImageReplacement, parseAssetBlockAttributes } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { closeHistory } from '@tiptap/pm/history';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Download, FileArchive, FileText, LoaderCircle } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { useEditorEditable } from '../editor/editability-context';
import { ZoomableImage } from '../media/image-viewer';
import type { AssetApi } from './asset-api';
import { useAssetContent, useProtectedImage } from './asset-content';
import { ImagePresentationFrame } from './image-controls';
import '../editor/editor-content.css';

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
      className="asset-image mx-0 my-5 w-[min(100%,46rem)] min-[960px]:[[data-reading-width=wide]_&]:w-full [&_img]:block [&_img]:max-w-full [&_img]:h-auto [&_img]:shadow-kb-card"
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
        gestureKey={`${asset.blockId}:${asset.assetId}`}
        editor={editor}
        getPos={getPos}
        actions={
          <>
            {editable && services && (
              <div className="asset-image-actions mt-2 flex w-full flex-wrap items-center gap-2 border-0 border-t border-solid border-kb-line pt-3 text-xs [&>[role=alert]]:m-0 [&>[role=alert]]:w-full [&>[role=alert]]:leading-5 [&>[role=alert]]:text-kb-danger">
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
                <Button
                  size="sm"
                  type="button"
                  disabled={busy}
                  aria-busy={busy}
                  onClick={() => picker.current?.click()}
                >
                  {busy ? '正在替换…' : '替换图片'}
                </Button>
                <label className="grid w-full gap-1.5 text-[13px] text-kb-fg">
                  替代文字
                  <Input
                    aria-label="图片替代文字"
                    value={alt}
                    placeholder="描述图片内容"
                    onChange={event => updateAttributes({ alt: event.currentTarget.value })}
                  />
                </label>
                {error && <p role="alert">{error}</p>}
              </div>
            )}
            <div className="asset-image-metadata flex flex-wrap justify-between gap-x-3 gap-y-1 py-1 text-[12px] leading-relaxed text-kb-fg-muted [overflow-wrap:anywhere]">
              <span>{asset.filename}</span>
              <span>
                {formatAssetSize(asset.size)} · {asset.mimeType}
              </span>
            </div>
          </>
        }
        width={asset.widthPercent ?? 100}
        alignment={asset.alignment ?? 'left'}
        height={asset.blockHeight}
        editable={
          editable && editor.extensionManager.extensions.some(extension => extension.name === 'imagePresentation')
        }
        onChange={attrs => {
          editor.view.dispatch(closeHistory(editor.state.tr));
          updateAttributes(attrs);
          editor.view.dispatch(closeHistory(editor.state.tr));
        }}
      >
        <div className="media-block-viewport">
          {image.url === undefined ? (
            image.error === undefined ? (
              <div
                className="block-feedback flex min-h-40 flex-col items-center justify-center gap-3 m-0 rounded-[10px] border border-kb-line bg-kb-subtle/70 p-5 text-sm text-kb-fg-muted"
                role="status"
                aria-busy="true"
              >
                <Skeleton className="h-20 w-36 rounded-lg" />
                <span className="text-xs text-kb-fg-faint">正在加载图片…</span>
              </div>
            ) : (
              <p
                className="block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 rounded-lg border border-dashed p-4 text-sm wrap-anywhere border-kb-danger bg-kb-danger-tint text-kb-danger"
                role="alert"
              >
                {image.error}{' '}
                <Button size="sm" type="button" onClick={image.retry}>
                  重试
                </Button>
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
        </div>

        {editable ? (
          <label className="asset-image-caption mt-1 block text-center text-sm text-kb-fg-muted">
            <span className="sr-only">图片说明</span>
            <Input
              className="min-h-7 border-transparent bg-transparent py-1 text-center text-base hover:border-kb-line/80 sm:text-sm"
              type="text"
              aria-label="图片说明"
              value={alt}
              placeholder="添加图片说明…"
              onChange={event => updateAttributes({ alt: event.currentTarget.value })}
            />
          </label>
        ) : alt.length > 0 ? (
          <figcaption title={alt} className="mt-2 text-center text-sm leading-6 text-kb-fg-muted">
            {alt}
          </figcaption>
        ) : null}
      </ImagePresentationFrame>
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
      if (getPlatform().kind !== 'web') {
        try {
          const { saveNativeFile } = await import('../../platform/save-file');
          const blob = await globalThis
            .fetch(resource.url, { signal: controller.signal })
            .then(response => response.blob());
          controller.signal.throwIfAborted();
          await saveNativeFile(blob, asset.filename);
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
      className="asset-attachment my-4 flex min-w-0 flex-wrap items-center gap-3 rounded-[10px] border border-solid border-kb-line bg-kb-surface p-3 text-[13px] transition-[border-color,box-shadow] duration-150 hover:border-kb-primary/35 hover:shadow-kb-card"
      data-blockid={asset.blockId}
      data-asset-id={asset.assetId}
      role="group"
      aria-label={`附件 ${asset.filename}`}
      contentEditable={false}
    >
      <span className="asset-attachment-icon grid size-10 shrink-0 place-items-center rounded-[10px] bg-kb-tint text-kb-tint-fg">
        {/zip|gzip|tar|rar|7z/i.test(asset.mimeType + asset.filename) ? (
          <FileArchive size={20} aria-hidden="true" />
        ) : (
          <FileText size={20} aria-hidden="true" />
        )}
      </span>
      <span className="asset-attachment-copy grid min-w-0 flex-1 gap-0.5 [&>strong]:font-medium [&>strong]:[overflow-wrap:anywhere] [&>span]:text-xs [&>span]:tabular-nums [&>span]:text-kb-fg-muted">
        <strong>{asset.filename}</strong>
        <span>
          {formatAssetSize(asset.size)} · {asset.mimeType}
        </span>
      </span>
      <Button
        size="sm"
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void download()}
        aria-label={`下载 ${asset.filename}`}
      >
        {busy ? (
          <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />
        ) : (
          <Download size={15} aria-hidden="true" />
        )}
        {busy ? '下载中…' : '下载'}
      </Button>
      {error === null ? null : (
        <span className="w-full text-xs leading-6 text-kb-danger" role="alert">
          {error}
        </span>
      )}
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
