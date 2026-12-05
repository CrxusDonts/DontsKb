import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, Hash, Link2, Paperclip, Plus, RotateCw, SlidersHorizontal, X } from 'lucide-react';
import { type RefObject, useRef } from 'react';
import { CaptureImage } from '../listing/capture-card';
import type { CaptureDraft } from './capture-store';
import { normalizeTagInput } from './capture-tags';
import { LocalFileThumb } from './local-file-thumb';

export function QuickCaptureBarExpandedTray({
  draft,
  urlPreview,
  locked,
  hasAssetApi,
  fileInput,
  completedByAssetId,
  effectiveTags,
  tagPopoverOpen,
  onTagPopoverOpenChange,
  tagInput,
  onTagInputChange,
  filteredSuggestions,
  created,
  retryPending,
  submitting,
  canSubmit,
  submitDisabledForRetry,
  hasDraftAttachmentsOrStatus,
  tooLong,
  error,
  onRemoveUploadedAsset,
  onRetryUpload,
  onRemovePendingUpload,
  onAddManualTag,
  onRemoveTag,
  onExpand,
  onCollapse,
  onSubmit,
}: {
  draft: CaptureDraft | null;
  urlPreview: string | null;
  locked: boolean;
  hasAssetApi: boolean;
  fileInput: RefObject<HTMLInputElement | null>;
  completedByAssetId: ReadonlyMap<string, File>;
  effectiveTags: readonly string[];
  tagPopoverOpen: boolean;
  onTagPopoverOpenChange: (open: boolean) => void;
  tagInput: string;
  onTagInputChange: (value: string) => void;
  filteredSuggestions: readonly string[];
  created: boolean;
  retryPending: boolean;
  submitting: boolean;
  canSubmit: boolean;
  submitDisabledForRetry: boolean;
  hasDraftAttachmentsOrStatus: boolean;
  tooLong: boolean;
  error: string;
  onRemoveUploadedAsset: (assetId: string) => void;
  onRetryUpload: (uploadId: string) => void;
  onRemovePendingUpload: (uploadId: string) => void;
  onAddManualTag: (raw: string) => void;
  onRemoveTag: (tag: string) => void;
  onExpand: () => void;
  onCollapse: () => void;
  onSubmit: (retry: boolean) => void;
}) {
  const tagComposing = useRef(false);

  return (
    <>
      {urlPreview && (
        <div className="mt-2.5 flex items-center gap-2 rounded-full bg-kb-well px-3 py-1.5 text-[12px] text-kb-ink-2 [overflow-wrap:anywhere]">
          <Link2 size={14} className="shrink-0 text-kb-amber" aria-hidden />
          <span className="truncate">{urlPreview} · 将保存原始网址与材料，并自动提取网页正文快照</span>
        </div>
      )}

      {!!draft && (draft.assetIds.length > 0 || draft.uploads.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2" aria-label="已附带图片">
          {draft.assetIds.map(assetId => {
            const localFile = completedByAssetId.get(assetId);
            return (
              <div
                key={assetId}
                className="group relative size-12 overflow-hidden rounded-kb-ribbon border-[0.5px] border-kb-hairline bg-kb-well"
              >
                {localFile ? <LocalFileThumb file={localFile} /> : <CaptureImage assetId={assetId} alt="已上传图片" />}
                {!locked && (
                  <button
                    type="button"
                    aria-label="移除图片"
                    onClick={() => onRemoveUploadedAsset(assetId)}
                    className="absolute top-0.5 right-0.5 grid size-5 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-kb-float-bg/85 p-0 text-kb-float-fg opacity-0 transition-opacity hover:bg-kb-float-bg group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                )}
              </div>
            );
          })}
          {draft.uploads.map(item => (
            <div
              key={item.id}
              className={`relative size-12 overflow-hidden rounded-kb-ribbon border-[0.5px] border-solid bg-kb-well ${item.status === 'failed' ? 'border-kb-danger' : 'border-kb-hairline'}`}
            >
              <LocalFileThumb file={item.file} />
              <div className="absolute inset-0 flex items-center justify-center bg-kb-float-bg/50 text-kb-float-fg">
                {item.status === 'uploading' ? (
                  <Spinner label="上传中" />
                ) : (
                  <button
                    type="button"
                    aria-label="重试上传"
                    disabled={locked}
                    onClick={() => onRetryUpload(item.id)}
                    className="grid size-6 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-kb-danger-solid p-0 text-kb-on-danger hover:bg-kb-danger-solid/90"
                  >
                    <RotateCw className="size-3.5" aria-hidden />
                  </button>
                )}
              </div>
              {!locked && (
                <button
                  type="button"
                  aria-label="取消上传"
                  onClick={() => onRemovePendingUpload(item.id)}
                  className="absolute top-0.5 right-0.5 grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-kb-float-bg/90 p-0 text-kb-float-fg"
                >
                  <X className="size-2.5" aria-hidden />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {effectiveTags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" aria-label="待附加标签">
          {effectiveTags.map(tag => (
            <span
              key={tag}
              className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-kb-well px-2.5 text-[12px] text-kb-ink-2"
            >
              <span>#{tag}</span>
              {!locked && (
                <button
                  type="button"
                  aria-label={`移除标签：${tag}`}
                  onClick={() => onRemoveTag(tag)}
                  className="grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-ink-3 hover:bg-kb-hover hover:text-kb-ink"
                >
                  <X className="size-3" aria-hidden />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <div className="mt-3 flex min-w-0 items-center gap-1.5 border-t-[0.5px] border-kb-hairline pt-2.5">
        <TooltipProvider>
          <Tooltip content={hasAssetApi ? '添加图片（也支持粘贴或拖拽）' : '添加图片或文件'}>
            <IconButton
              size="sm"
              label="添加图片或文件"
              icon={<Paperclip aria-hidden="true" />}
              disabled={locked}
              onClick={event => {
                if (hasAssetApi && fileInput.current) {
                  fileInput.current.click();
                  return;
                }
                event.currentTarget.focus({ preventScroll: true });
                onExpand();
              }}
            />
          </Tooltip>
          <Popover open={tagPopoverOpen} onOpenChange={onTagPopoverOpenChange}>
            <Tooltip content="添加标签" disabled={tagPopoverOpen}>
              <span className="inline-flex">
                <PopoverTrigger asChild>
                  <IconButton size="sm" label="添加标签" icon={<Hash aria-hidden="true" />} disabled={locked} />
                </PopoverTrigger>
              </span>
            </Tooltip>
            <PopoverContent align="start" className="w-60 p-2.5">
              <form
                className="flex items-center gap-1.5"
                onSubmit={event => {
                  event.preventDefault();
                  onAddManualTag(tagInput);
                }}
              >
                <Input
                  value={tagInput}
                  onCompositionStart={() => {
                    tagComposing.current = true;
                  }}
                  onCompositionEnd={() => {
                    tagComposing.current = false;
                  }}
                  onChange={event => onTagInputChange(event.target.value)}
                  placeholder="输入标签名…"
                  aria-label="输入标签名"
                  className="h-8 text-xs max-md:text-base"
                  onKeyDown={event => {
                    if (event.key === 'Enter' && (tagComposing.current || isImeComposing(event)))
                      event.preventDefault();
                  }}
                />
                <Button size="sm" type="submit" disabled={!normalizeTagInput(tagInput)}>
                  <Plus className="size-3.5" aria-hidden />
                </Button>
              </form>
              {filteredSuggestions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {filteredSuggestions.map(tag => (
                    <Button
                      key={tag}
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 rounded-full border-0 bg-kb-well px-2.5 text-[12px] font-normal text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
                      onClick={() => onAddManualTag(tag)}
                    >
                      #{tag}
                    </Button>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>
          {hasAssetApi && (
            <Tooltip content="添加标题或追记">
              <IconButton
                size="sm"
                label="添加标题或追记"
                icon={<SlidersHorizontal aria-hidden="true" />}
                disabled={locked}
                onClick={event => {
                  event.currentTarget.focus({ preventScroll: true });
                  onExpand();
                }}
              />
            </Tooltip>
          )}
        </TooltipProvider>

        {created ? (
          <span role="status" className="inline-flex items-center gap-1 text-xs text-kb-success">
            <Check aria-hidden className="size-3.5" />
            已收集
          </span>
        ) : retryPending ? (
          <span role="status" className="text-xs text-kb-warning">
            保存结果待确认
          </span>
        ) : (
          <span className="hidden text-[11px] text-kb-fg-faint @[460px]:inline">
            {hasAssetApi ? '粘贴截图 · Enter 收集 · Shift+Enter 换行' : 'Enter 收集 · Shift+Enter 换行'}
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          {!hasDraftAttachmentsOrStatus && !retryPending && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={event => {
                event.stopPropagation();
                onCollapse();
              }}
            >
              收起
            </Button>
          )}
          <Button
            aria-label={submitting ? '保存中…' : undefined}
            variant="primary"
            size="sm"
            className="min-w-[88px]"
            busy={submitting}
            disabled={retryPending ? submitDisabledForRetry : !canSubmit}
            onClick={() => onSubmit(retryPending)}
          >
            {retryPending ? '重试' : '保存收集'}
          </Button>
        </div>
      </div>

      {tooLong ? (
        <p role="alert" className="m-0 mt-1.5 text-xs text-kb-danger">
          正文最多 20000 字，请缩短后收集。
        </p>
      ) : null}
      {error && !retryPending ? (
        <p role="alert" className="m-0 mt-1.5 text-xs text-kb-danger">
          {error}
        </p>
      ) : null}
    </>
  );
}
