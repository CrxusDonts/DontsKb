import { Button } from '@dontskb/ui/kit/button';
import { Spinner } from '@dontskb/ui/kit/spinner';
import type { FilePondElement, FilePondEntry } from 'filepond';
import type {} from 'filepond/types/react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { AssetApi } from '../assets/asset-api';
import { blogCoverFile, coverImageTypes } from './blog-cover-file';
import { PublicationCover } from './publication-summary';

type Selection = { file: File; operationId: string; assetId?: string; controller?: AbortController };

export function BlogCoverField({
  assetId,
  assets,
  disabled,
  onChange,
  onBusy,
}: {
  assetId: string | null;
  assets: AssetApi;
  disabled: boolean;
  onChange: (id: string | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const help = useId();
  const pond = useRef<FilePondElement>(null);
  const fallback = useRef<HTMLInputElement>(null);
  const selected = useRef<Selection | null>(null);
  const [ready, setReady] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const mounted = useRef(false);
  const blocked = useRef(disabled);
  blocked.current = disabled;
  const clipboardVersion = useRef(0);

  useLayoutEffect(() => {
    mounted.current = true;
    void import('./blog-cover-pond')
      .then(() => {
        if (mounted.current && customElements.get('file-pond')) setReady(true);
      })
      .catch(() => {
        /* The native file picker remains available. */
      });
    return () => {
      mounted.current = false;
      clipboardVersion.current++;
      selected.current?.controller?.abort();
      selected.current = null;
      onBusy(false);
    };
  }, [onBusy]);

  const send = async (selection: Selection) => {
    const controller = new AbortController();
    selection.controller = controller;
    setCanRetry(false);
    setError('');
    setUploading(true);
    onBusy(true);
    let validated = false;
    try {
      const file = await blogCoverFile(selection.file);
      controller.signal.throwIfAborted();
      validated = true;
      const asset = await assets.upload(file, controller.signal, {
        operationId: selection.operationId,
        ...(selection.assetId ? { resumeAssetId: selection.assetId } : {}),
        onUploadStarted: async id => {
          selection.assetId = id;
        },
      });
      controller.signal.throwIfAborted();
      if (selected.current === selection) {
        onChange(asset.id);
        selected.current = null;
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : '封面上传失败。');
        setCanRetry(validated);
      }
    } finally {
      if (!controller.signal.aborted) {
        setUploading(false);
        onBusy(false);
      }
    }
  };

  const take = (file: File) => {
    if (blocked.current || !mounted.current) return;
    clipboardVersion.current++;
    selected.current?.controller?.abort();
    const selection = { file, operationId: crypto.randomUUID() };
    selected.current = selection;
    void send(selection);
  };
  const rejectInput = (message: string) => {
    setCanRetry(false);
    setError(message);
  };
  const acceptFiles = (files: File[]) => {
    clipboardVersion.current++;
    if (blocked.current) return;
    if (files.length === 1) {
      if (ready && pond.current) pond.current.entries = [files[0]!];
      else take(files[0]!);
    } else
      rejectInput(files.length ? '每次只能选择一张封面。' : '剪贴板里没有图片。可在系统文件选择器中输入文件路径。');
  };
  const entriesChanged = (entries: FilePondEntry[]) => {
    const file = entries.find(entry => 'file' in entry && entry.file instanceof File);
    if (!file || !('file' in file) || !file.file) return;
    pond.current?.removeEntries(file.id);
    take(file.file);
  };
  const pasteClipboard = async () => {
    const version = ++clipboardVersion.current;
    try {
      const items = await navigator.clipboard.read();
      const images = await Promise.all(
        items.flatMap(item => {
          const type = coverImageTypes.find(type => item.types.includes(type));
          return type ? [item.getType(type).then(blob => new File([blob], '粘贴图片.' + type.slice(6), { type }))] : [];
        }),
      );
      if (mounted.current && version === clipboardVersion.current) acceptFiles(images);
    } catch {
      if (mounted.current && version === clipboardVersion.current)
        rejectInput('请聚焦封面区，使用 Ctrl+V 或 ⌘V 粘贴图片。');
    }
  };
  return (
    <section
      role="region"
      aria-label="文章封面"
      aria-describedby={help}
      tabIndex={0}
      className="grid gap-2 rounded-kb-tile bg-kb-well/50 p-4 focus-visible:outline-2 focus-visible:outline-kb-amber"
      onPaste={event => {
        if (disabled) return;
        event.preventDefault();
        event.stopPropagation();
        const files = Array.from(event.clipboardData.files);
        acceptFiles(
          files.length ? files : Array.from(event.clipboardData.items).flatMap(item => item.getAsFile() ?? []),
        );
      }}
      onDragOverCapture={event => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDropCapture={event => {
        event.preventDefault();
        event.stopPropagation();
        if (disabled) return;
        const files = Array.from(event.dataTransfer.files);
        if (!files.length || event.dataTransfer.items[0]?.webkitGetAsEntry?.()?.isDirectory)
          rejectInput('请拖入一个本地图片文件。');
        else acceptFiles(files);
      }}
    >
      <span className="text-[13px] font-medium text-kb-ink">封面（可选）</span>
      {assetId && (
        <div className="overflow-hidden rounded-kb-ribbon bg-kb-well [&>img]:h-28 [&>img]:w-full [&>img]:rounded-kb-ribbon [&>img]:object-contain">
          <PublicationCover assetId={assetId} />
        </div>
      )}
      {ready ? (
        <file-pond
          ref={pond}
          disabled={disabled}
          maxFiles={1}
          accept={coverImageTypes.join(',')}
          onentrieschange={event => entriesChanged(event.detail)}
          style={{ display: 'block', minHeight: 44 }}
        />
      ) : null}
      <input
        hidden
        ref={fallback}
        type="file"
        accept={coverImageTypes.join(',')}
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) acceptFiles(files);
        }}
      />
      <div className="flex flex-wrap gap-2">
        {!ready && (
          <Button size="sm" onClick={() => fallback.current?.click()}>
            {assetId ? '更换封面' : '上传封面'}
          </Button>
        )}
        {typeof navigator.clipboard?.read === 'function' && (
          <Button size="sm" variant="ghost" onClick={() => void pasteClipboard()}>
            粘贴图片
          </Button>
        )}
        {assetId && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              selected.current?.controller?.abort();
              selected.current = null;
              clipboardVersion.current++;
              setCanRetry(false);
              setUploading(false);
              onBusy(false);
              setError('');
              onChange(null);
            }}
          >
            移除封面
          </Button>
        )}
      </div>
      <p id={help} className="m-0 text-xs leading-5 text-kb-fg-muted">
        支持 PNG、JPEG、WebP、GIF、AVIF，最大 6 MiB。聚焦此处可粘贴截图，也可在文件选择器中输入路径。
      </p>
      {uploading && (
        <span role="status" className="text-xs text-kb-fg-muted">
          <Spinner className="me-1.5 align-middle" />
          正在上传封面…
        </span>
      )}
      {error && (
        <div className="flex items-center gap-2">
          <span role="alert" className="text-xs text-kb-danger">
            {error}
          </span>
          {canRetry && (
            <Button
              size="sm"
              onClick={() => {
                if (selected.current) void send(selected.current);
              }}
            >
              重试上传
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
