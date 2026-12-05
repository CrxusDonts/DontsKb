import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Paperclip as PlusIcon, X as XIcon } from 'lucide-react';
import { useRef } from 'react';
import { CaptureImage } from '../listing/capture-card';
import type { CaptureDraft } from './capture-store';
import { LocalFileThumb } from './local-file-thumb';

export function CaptureComposerExtraFields({
  draft,
  locked,
  effectiveTags,
  tagInput,
  onTagInputChange,
  filteredSuggestions,
  onEdit,
  onAddManualTag,
  onRemoveTag,
  onAddImageFiles,
}: {
  draft: CaptureDraft;
  locked: boolean;
  effectiveTags: readonly string[];
  tagInput: string;
  onTagInputChange: (value: string) => void;
  filteredSuggestions: readonly string[];
  onEdit: (patch: Partial<CaptureDraft>) => void;
  onAddManualTag: (raw: string) => boolean;
  onRemoveTag: (tag: string) => void;
  onAddImageFiles: (files: File[]) => void;
}) {
  const tagComposing = useRef(false);

  return (
    <div className="capture-composer-more mt-3.5 grid gap-4 border-0 border-t-[0.5px] border-solid border-kb-hairline pt-4 [&>label]:grid [&>label]:gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-ink-2">
      <label>
        自定义标题
        <Input
          className="text-sm max-md:text-base"
          readOnly={locked}
          value={draft.title}
          onChange={event => onEdit({ title: event.target.value })}
        />
      </label>
      <label>
        首条追记
        <Textarea
          className="resize-y rounded-kb-tile text-sm max-md:text-base leading-6"
          readOnly={locked}
          rows={2}
          value={draft.entry}
          onChange={event => onEdit({ entry: event.target.value })}
        />
      </label>
      <div className="grid gap-2 text-[13px] text-kb-ink-2">
        <span>标签</span>
        {effectiveTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {effectiveTags.map(tag => (
              <span
                key={tag}
                className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-kb-well px-2.5 text-xs text-kb-ink-2"
              >
                <span>#{tag}</span>
                {!locked && (
                  <button
                    type="button"
                    aria-label={`移除标签：${tag}`}
                    onClick={() => onRemoveTag(tag)}
                    className="grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-ink-3 hover:bg-kb-hover hover:text-kb-ink"
                  >
                    <XIcon size={11} aria-hidden="true" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <Input
            className="text-sm max-md:text-base"
            readOnly={locked}
            value={tagInput}
            placeholder="输入标签后按回车添加…"
            aria-label="添加卡片标签"
            onCompositionStart={() => {
              tagComposing.current = true;
            }}
            onCompositionEnd={() => {
              tagComposing.current = false;
            }}
            onChange={event => onTagInputChange(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter' || tagComposing.current || isImeComposing(event)) return;
              event.preventDefault();
              if (onAddManualTag(tagInput)) onTagInputChange('');
            }}
          />
        </div>
        {filteredSuggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label="已有标签建议">
            {filteredSuggestions.map(tag => (
              <Button
                key={tag}
                type="button"
                size="sm"
                variant="ghost"
                disabled={locked}
                className="h-7 rounded-full border-0 bg-kb-well px-2.5 text-[12px] font-normal text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
                onClick={() => {
                  if (onAddManualTag(tag)) onTagInputChange('');
                }}
              >
                #{tag}
              </Button>
            ))}
          </div>
        )}
      </div>
      <label className="capture-file grid gap-2 rounded-kb-tile border border-dashed border-kb-hairline-strong bg-kb-well/50 p-4 text-sm text-kb-ink-2">
        <span className="flex items-center gap-2 text-[13px] font-medium text-kb-ink">
          <PlusIcon size={15} aria-hidden="true" />
          添加图片
        </span>
        <input
          aria-label="添加图片"
          disabled={locked}
          className="w-full min-w-0 text-[13px] file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-kb-reading-surface-solid file:px-3.5 file:py-1.5 file:text-[12.5px] file:font-medium file:text-kb-ink file:shadow-kb-glass hover:file:bg-kb-well"
          type="file"
          accept="image/*"
          multiple
          onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length) onAddImageFiles(files);
          }}
        />
      </label>
    </div>
  );
}

export function CaptureComposerAttachments({
  draft,
  locked,
  completedByAssetId,
  onRemoveUploadedAsset,
  onRetryUpload,
  onRemovePendingUpload,
}: {
  draft: CaptureDraft;
  locked: boolean;
  completedByAssetId: ReadonlyMap<string, File>;
  onRemoveUploadedAsset: (assetId: string) => void;
  onRetryUpload: (uploadId: string) => void;
  onRemovePendingUpload: (uploadId: string) => void;
}) {
  return (
    <>
      {draft.assetIds.length ? (
        <div className="mt-4 grid gap-2">
          <p className="m-0 text-sm text-kb-ink-2">已上传 {draft.assetIds.length} 张图片</p>
          <div className="flex flex-wrap gap-2" aria-label="已上传图片列表">
            {draft.assetIds.map(assetId => {
              const localFile = completedByAssetId.get(assetId);
              return (
                <div
                  key={assetId}
                  className="group relative size-14 overflow-hidden rounded-kb-ribbon border-[0.5px] border-kb-hairline bg-kb-well"
                >
                  {localFile ? (
                    <LocalFileThumb file={localFile} />
                  ) : (
                    <CaptureImage assetId={assetId} alt="已上传图片" />
                  )}
                  {!locked && (
                    <button
                      type="button"
                      aria-label="移除图片"
                      onClick={() => onRemoveUploadedAsset(assetId)}
                      className="absolute top-0.5 right-0.5 grid size-5 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-kb-float-bg/85 p-0 text-kb-float-fg opacity-85 transition-opacity hover:opacity-100"
                    >
                      <XIcon size={11} aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {draft.uploads.length ? (
        <ul className="capture-upload-list my-4 grid list-none gap-2 p-0 [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-2.5 [&>li]:rounded-kb-tile [&>li]:border-[0.5px] [&>li]:border-kb-hairline [&>li]:bg-kb-well/65 [&>li]:p-3 [&>li]:text-sm [&>li>span:first-of-type]:flex-1 [&>li>span:first-of-type]:min-w-0 [&>li>span:first-of-type]:[overflow-wrap:anywhere]">
          {draft.uploads.map(item => (
            <li key={item.id}>
              <div className="size-10 shrink-0 overflow-hidden rounded-kb-ribbon border-[0.5px] border-kb-hairline bg-kb-reading-surface-solid">
                <LocalFileThumb file={item.file} />
              </div>
              <span>{item.file.name}</span>
              <span className="text-kb-ink-2">
                {item.status === 'uploading' && <Spinner className="me-1.5 align-middle" />}
                {item.status === 'uploading' ? '上传中…' : '上传失败'}
              </span>
              {item.status === 'failed' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={locked}
                  onClick={() => onRetryUpload(item.id)}
                >
                  重试上传
                </Button>
              ) : null}
              {!locked && (
                <IconButton
                  size="sm"
                  label="取消上传"
                  onClick={() => onRemovePendingUpload(item.id)}
                  icon={<XIcon size={14} aria-hidden="true" />}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {draft.uploads.some(item => item.status === 'uploading') ? (
        <p role="status" className="mb-0 mt-4 text-sm leading-6 text-kb-ink-2">
          {draft.rawText.trim() ? '图片上传完成后即可保存，也可以仅保存文字和链接。' : '图片上传完成后即可保存。'}
        </p>
      ) : null}
    </>
  );
}
