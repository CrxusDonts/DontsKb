import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Textarea } from '@dontskb/ui/kit/textarea';
import {
  ChevronDown as CaretDownIcon,
  CircleCheck as CheckCircleIcon,
  Link as LinkIcon,
  Inbox as TrayIcon,
} from 'lucide-react';
import { type RefObject, useRef } from 'react';
import { CaptureComposerAttachments, CaptureComposerExtraFields } from './capture-composer-fields';
import type { CaptureDraft } from './capture-store';

export function CaptureComposerLeaveDialog({
  message,
  onResolve,
  inputRef,
}: {
  message: string | undefined;
  onResolve: (confirmed: boolean) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const returnTo = useRef<HTMLElement | null>(null);
  return (
    <Dialog
      open={Boolean(message)}
      onOpenChange={next => {
        if (!next) onResolve(false);
      }}
    >
      <DialogContent
        size="sm"
        className="kb-reading-sheet rounded-kb-hero-panel"
        onKeyDown={event => {
          // Focus can enter the confirmation before Radix updates its stack of dismissable layers.
          if (event.key === 'Escape' && !isImeComposing(event)) {
            event.preventDefault();
            event.stopPropagation();
            onResolve(false);
          }
        }}
        onOpenAutoFocus={() => {
          const active = document.activeElement;
          returnTo.current =
            active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement ? active : inputRef.current;
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const target = returnTo.current;
          if (target?.isConnected && !target.closest('[inert]')) target.focus({ preventScroll: true });
        }}
      >
        <DialogTitle>有修改尚未保存</DialogTitle>
        <DialogDescription>{message}</DialogDescription>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onResolve(false)}>
            继续收集
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              returnTo.current = null;
              onResolve(true);
            }}
          >
            保留草稿并关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CaptureComposerBody({
  draft,
  status,
  locked,
  error,
  finalMessage,
  pendingText,
  appendCombinedTooLong,
  urlPreview,
  more,
  onToggleMore,
  effectiveTags,
  tagInput,
  onTagInputChange,
  filteredSuggestions,
  completedByAssetId,
  inputRef,
  onEdit,
  onAddManualTag,
  onRemoveTag,
  onAddImageFiles,
  onRemoveUploadedAsset,
  onRetryUpload,
  onRemovePendingUpload,
  onSubmit,
  onContinueCollecting,
}: {
  draft: CaptureDraft | null;
  status: 'idle' | 'saving' | 'saved' | 'unknown';
  locked: boolean;
  error: string;
  finalMessage: string;
  pendingText?: { text: string; onApplied: () => void } | undefined;
  appendCombinedTooLong: boolean;
  urlPreview: string | null;
  more: boolean;
  onToggleMore: () => void;
  effectiveTags: readonly string[];
  tagInput: string;
  onTagInputChange: (value: string) => void;
  filteredSuggestions: readonly string[];
  completedByAssetId: ReadonlyMap<string, File>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onEdit: (patch: Partial<CaptureDraft>) => void;
  onAddManualTag: (raw: string) => boolean;
  onRemoveTag: (tag: string) => void;
  onAddImageFiles: (files: File[]) => void;
  onRemoveUploadedAsset: (assetId: string) => void;
  onRetryUpload: (uploadId: string) => void;
  onRemovePendingUpload: (uploadId: string) => void;
  onSubmit: (textOnly?: boolean) => void;
  onContinueCollecting: () => void;
}) {
  return (
    <>
      {draft ? (
        <form
          onKeyDown={event => {
            if (event.key === 'Enter' && isImeComposing(event)) event.preventDefault();
          }}
          onSubmit={event => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-kb-fg-muted [&>span]:inline-flex [&>span]:items-center [&>span]:gap-2">
            <span>
              <TrayIcon size={15} aria-hidden="true" />
              快速收集 · 想法、链接、摘录与图片
            </span>
            <span>草稿保存在本机</span>
          </div>
          {pendingText ? (
            <aside className="mb-3 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/70 p-4">
              <p className="m-0 mb-2 max-h-24 overflow-auto whitespace-pre-wrap text-sm text-kb-ink-2">
                {pendingText.text}
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={locked || appendCombinedTooLong}
                onClick={() => {
                  onEdit({ rawText: [draft.rawText, pendingText.text].filter(Boolean).join('\n\n') });
                  pendingText.onApplied();
                  inputRef.current?.focus();
                }}
              >
                追加到收集内容
              </Button>
            </aside>
          ) : null}
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <label htmlFor="capture-input" className="sr-only">
              收集内容
            </label>
            <Textarea
              className="min-h-40 resize-y rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/45 px-4 py-3 text-[15px] max-md:text-base leading-7 text-kb-ink shadow-none focus-visible:bg-kb-reading-surface-solid focus-visible:ring-2 focus-visible:ring-kb-ring"
              id="capture-input"
              ref={inputRef}
              readOnly={locked}
              aria-describedby={error ? 'capture-composer-error' : undefined}
              value={draft.rawText}
              onChange={event => onEdit({ rawText: event.target.value })}
              placeholder="粘贴链接、留下摘录，或写下一个念头…"
              rows={5}
            />
            {urlPreview ? (
              <div className="capture-composer-preview mt-3 flex items-center gap-2 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/80 px-3.5 py-2.5 text-sm leading-6 text-kb-ink-2 [overflow-wrap:anywhere]">
                <LinkIcon size={16} className="shrink-0 text-kb-amber" aria-hidden="true" />
                <span>{urlPreview} · 将保存原始网址与材料，并自动提取网页正文快照</span>
              </div>
            ) : null}
            <Button
              className="mt-3"
              variant="ghost"
              size="sm"
              type="button"
              disabled={locked}
              aria-expanded={more}
              onClick={onToggleMore}
            >
              标题、追记与图片
              <CaretDownIcon size={14} className={more ? 'rotate-180' : ''} aria-hidden="true" />
            </Button>
            {more ? (
              <CaptureComposerExtraFields
                draft={draft}
                locked={locked}
                effectiveTags={effectiveTags}
                tagInput={tagInput}
                onTagInputChange={onTagInputChange}
                filteredSuggestions={filteredSuggestions}
                onEdit={onEdit}
                onAddManualTag={onAddManualTag}
                onRemoveTag={onRemoveTag}
                onAddImageFiles={onAddImageFiles}
              />
            ) : null}
          </fieldset>
          <CaptureComposerAttachments
            draft={draft}
            locked={locked}
            completedByAssetId={completedByAssetId}
            onRemoveUploadedAsset={onRemoveUploadedAsset}
            onRetryUpload={onRetryUpload}
            onRemovePendingUpload={onRemovePendingUpload}
          />
          <footer className="mt-5 flex flex-wrap justify-end gap-2.5 border-t-[0.5px] border-kb-hairline pt-4">
            {draft.uploads.length || draft.assetRecoveryRequired ? (
              <Button
                type="button"
                variant="secondary"
                disabled={locked || !draft.rawText.trim()}
                onClick={() => onSubmit(true)}
              >
                仅保存文字和链接
              </Button>
            ) : null}
            <Button
              busy={status === 'saving'}
              aria-label={status === 'saving' ? '保存中…' : undefined}
              className="capture-composer-save min-w-24"
              variant="primary"
              type="submit"
              disabled={
                status === 'saving' ||
                Boolean(draft.assetRecoveryRequired) ||
                draft.uploads.length > 0 ||
                (!draft.rawText.trim() && !draft.assetIds.length)
              }
            >
              {status === 'unknown' ? '重试保存' : '保存'}
            </Button>
          </footer>
        </form>
      ) : status === 'saved' ? (
        <div className="capture-composer-success flex flex-wrap items-center gap-3 py-8 [&>p]:w-full [&>p]:text-lg [&>p]:font-semibold">
          <CheckCircleIcon size={36} aria-hidden="true" className="text-kb-amber" />
          <p className="my-2 font-kb-ui text-kb-ink">内容已放进收集箱</p>
          <Button type="button" variant="secondary" onClick={onContinueCollecting}>
            继续收集
          </Button>
        </div>
      ) : !error ? (
        <p className="text-sm text-kb-ink-2" role="status">
          <Spinner className="me-1.5 align-middle" />
          正在恢复本机草稿…
        </p>
      ) : null}
      {error ? (
        <p
          id="capture-composer-error"
          className="capture-composer-error mb-0 mt-4 rounded-kb-tile border-[0.5px] border-solid border-kb-danger/30 bg-kb-danger-tint px-3.5 py-2.5 text-sm leading-6 text-kb-danger"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {finalMessage}
      </p>
    </>
  );
}
