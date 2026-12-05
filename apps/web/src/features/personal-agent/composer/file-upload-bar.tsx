import { Spinner } from '@dontskb/ui/kit/spinner';
import { AlertCircle, File, FileSpreadsheet, FileText, Image as ImageIcon, RotateCw, Upload, X } from 'lucide-react';
import { formatAssetSize } from '../../../ui/format-bytes';
import type { AssetUploadSnapshot } from '../../assets/asset-upload-controller';
import { Button } from '../cuelark/button';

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
      className="kb-glass-chrome pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 rounded-kb-hero-panel border-2 border-dashed border-kb-amber/55 px-4 text-center"
    >
      {isDocument ? (
        <FileText aria-hidden className="size-5 text-kb-amber" />
      ) : (
        <Upload aria-hidden className="size-5 text-kb-amber" />
      )}
      <p className="m-0 text-xs font-semibold text-kb-ink">
        {isDocument ? '松开以挂载页面为上下文' : '松开上传文件到本次任务'}
      </p>
      <p className="m-0 text-[11px] text-kb-ink-2">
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
            className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-kb-well pl-2.5 pr-1 text-xs text-kb-ink"
          >
            <Icon aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
            <span className="min-w-0 max-w-40 truncate" title={item.fileName}>
              {item.fileName}
            </span>
            <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-3">{formatAssetSize(item.size)}</span>
            <Button
              title="移除文件"
              variant="ghost"
              size="icon-sm"
              className="size-5 rounded-full text-kb-ink-2 hover:text-kb-ink [&_svg]:size-3"
              aria-label={`移除文件 ${item.fileName}`}
              disabled={disabled}
              onClick={() => onRemoveUploaded(item.id)}
            >
              <X aria-hidden />
            </Button>
          </span>
        );
      })}
      {pending.map(upload => (
        <span
          key={`pending:${upload.id}`}
          role="status"
          data-upload-status={upload.status}
          className={`inline-flex h-7 max-w-full items-center gap-1.5 rounded-full pl-2.5 pr-1 text-xs ${
            upload.status === 'failed' ? 'bg-kb-danger-tint text-kb-danger' : 'bg-kb-well text-kb-ink-2'
          }`}
        >
          {upload.status === 'uploading' ? <Spinner /> : <AlertCircle aria-hidden className="size-3.5 shrink-0" />}
          <span className="min-w-0 max-w-36 truncate" title={upload.file.name}>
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
          <Button
            title="取消上传"
            variant="ghost"
            size="icon-sm"
            className="size-5 rounded-full text-kb-ink-2 hover:text-kb-ink [&_svg]:size-3"
            aria-label={`取消上传 ${upload.file.name}`}
            onClick={() => onRemovePending(upload.id)}
          >
            <X aria-hidden />
          </Button>
        </span>
      ))}
    </>
  );
}
