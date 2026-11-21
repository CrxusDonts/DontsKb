import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import {
  AlertCircle,
  File,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  RotateCw,
  Upload,
  X,
} from 'lucide-react';
import { formatAssetSize } from '../../assets/asset-node-view';
import type { AssetUploadSnapshot } from '../../assets/asset-upload-controller';

export interface ComposerInputAsset {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
}

function fileIcon(fileName: string, contentType?: string) {
  const lower = fileName.toLowerCase();
  const mime = (contentType ?? '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|svg)$/.test(lower)) return ImageIcon;
  if (/\.(csv|tsv|xlsx?|ods)$/.test(lower) || mime.includes('spreadsheet') || mime === 'text/csv')
    return FileSpreadsheet;
  if (/\.(pdf|docx?|md|txt|json|html?|py|js|ts|ya?ml)$/.test(lower) || mime.startsWith('text/')) return FileText;
  return File;
}

export function ComposerDropOverlay({
  visible,
  mode = 'file',
}: {
  visible: boolean;
  mode?: 'file' | 'document' | undefined;
}) {
  if (!visible) return null;
  const isDocument = mode === 'document';
  return (
    <div
      aria-live="polite"
      data-composer-drop-overlay
      data-drop-mode={mode}
      className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 rounded-[20px] border-2 border-dashed border-kb-primary bg-kb-tint/90 px-4 text-center"
    >
      {isDocument ? (
        <FileText aria-hidden className="size-5 text-kb-primary" />
      ) : (
        <Upload aria-hidden className="size-5 text-kb-primary" />
      )}
      <p className="m-0 text-xs font-medium text-kb-tint-fg">
        {isDocument ? '松开以挂载页面为上下文' : '松开上传文件到本次任务'}
      </p>
      <p className="m-0 text-[11px] text-kb-fg-muted">
        {isDocument
          ? '页面内容将作为本次对话的参考上下文'
          : '支持 CSV / Excel / PDF / 图片 / 文本与代码（单文件最大 6 MB）'}
      </p>
    </div>
  );
}

export function ComposerFileChips({
  uploaded,
  pending,
  disabled,
  onRemoveUploaded,
  onRetryPending,
  onRemovePending,
}: {
  uploaded: ComposerInputAsset[];
  pending: readonly AssetUploadSnapshot[];
  disabled: boolean;
  onRemoveUploaded: (id: string) => void;
  onRetryPending: (id: string) => void;
  onRemovePending: (id: string) => void;
}) {
  if (uploaded.length === 0 && pending.length === 0) return null;
  return (
    <>
      {uploaded.map(item => {
        const Icon = fileIcon(item.fileName, item.contentType);
        return (
          <span
            key={`file:${item.id}`}
            data-uploaded-file-chip={item.id}
            className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-lg border border-kb-line bg-kb-subtle/80 pl-2 pr-1 text-xs text-kb-fg [[data-theme=dark]_&]:bg-kb-surface/70"
          >
            <Icon aria-hidden className="size-3.5 shrink-0 text-kb-primary" />
            <span className="max-w-40 truncate" title={item.fileName}>
              {item.fileName}
            </span>
            <span className="shrink-0 tabular-nums text-[11px] text-kb-fg-faint">{formatAssetSize(item.size)}</span>
            <Tooltip content="移除文件">
              <IconButton
                size="sm"
                className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
                label={`移除文件 ${item.fileName}`}
                icon={<X aria-hidden />}
                disabled={disabled}
                onClick={() => onRemoveUploaded(item.id)}
              />
            </Tooltip>
          </span>
        );
      })}
      {pending.map(upload => (
        <span
          key={`pending:${upload.id}`}
          role="status"
          data-upload-status={upload.status}
          className={`inline-flex h-7 max-w-full items-center gap-1.5 rounded-lg border pl-2 pr-1 text-xs ${
            upload.status === 'failed'
              ? 'border-kb-danger/40 bg-kb-danger-tint text-kb-danger'
              : 'border-kb-line bg-kb-subtle/80 text-kb-fg-muted [[data-theme=dark]_&]:bg-kb-surface/70'
          }`}
        >
          {upload.status === 'uploading' ? (
            <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
          ) : (
            <AlertCircle aria-hidden className="size-3.5 shrink-0" />
          )}
          <span className="max-w-36 truncate" title={upload.file.name}>
            {upload.file.name}
          </span>
          <span className="shrink-0 text-[11px]">
            {upload.status === 'uploading' ? '上传中…' : upload.error || '上传失败'}
          </span>
          {upload.status === 'failed' && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-5 px-1.5 text-[11px]"
              aria-label={`重试上传 ${upload.file.name}`}
              onClick={() => onRetryPending(upload.id)}
            >
              <RotateCw aria-hidden className="size-3" />
              重试
            </Button>
          )}
          <Tooltip content="取消上传">
            <IconButton
              size="sm"
              className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
              label={`取消上传 ${upload.file.name}`}
              icon={<X aria-hidden />}
              onClick={() => onRemovePending(upload.id)}
            />
          </Tooltip>
        </span>
      ))}
    </>
  );
}
