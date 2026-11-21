import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { ChevronDown, Hash, LoaderCircle, Pencil, RefreshCw, SendHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import { type KeyboardEvent, useRef } from 'react';
import { isImeComposing } from '../../../ui/ime';
import type { CaptureDetail } from '../capture-api';
import { formatCaptureShortTime } from '../listing/capture-copy';
import type { TitleSaveStatus } from './use-capture-detail-mutations';

export function CaptureDetailTimeline({
  detail,
  copyTitle,
  trashed,
  existingTags,
  titleDraft,
  titleStatus,
  onTitleChange,
  onTitleBlur,
  onTitleFocusChange,
  newTagInput,
  onNewTagInputChange,
  tagBusy,
  onAddTag,
  onRemoveTag,
  enrichmentExpanded,
  onToggleEnrichment,
  actionBusy,
  onReEnrich,
  entryInput,
  onEntryInputChange,
  entryBusy,
  onAddEntry,
  editingEntryId,
  editingEntryText,
  onStartEditEntry,
  onCancelEditEntry,
  onEditingEntryTextChange,
  onSaveEntryEdit,
  onDeleteEntry,
  className = '',
}: {
  detail: CaptureDetail;
  copyTitle: string;
  trashed: boolean;
  existingTags: readonly string[];
  titleDraft: string;
  titleStatus: TitleSaveStatus;
  onTitleChange: (value: string) => void;
  onTitleBlur: () => void;
  onTitleFocusChange?: (focused: boolean) => void;
  newTagInput: string;
  onNewTagInputChange: (value: string) => void;
  tagBusy: boolean;
  onAddTag: (raw: string) => void;
  onRemoveTag: (name: string) => void;
  enrichmentExpanded: boolean;
  onToggleEnrichment: () => void;
  actionBusy: boolean;
  onReEnrich: () => void;
  entryInput: string;
  onEntryInputChange: (value: string) => void;
  entryBusy: boolean;
  onAddEntry: () => void;
  editingEntryId: string | null;
  editingEntryText: string;
  onStartEditEntry: (entryId: string, body: string) => void;
  onCancelEditEntry: () => void;
  onEditingEntryTextChange: (value: string) => void;
  onSaveEntryEdit: (entryId: string) => void;
  onDeleteEntry: (entryId: string) => void;
  className?: string | undefined;
}) {
  const titleComposing = useRef(false);
  const tagComposing = useRef(false);
  const entryComposing = useRef(false);
  const editEntryComposing = useRef(false);

  const existingTagSet = new Set(detail.tags.map(tag => tag.name.toLocaleLowerCase()));

  return (
    <aside
      aria-label="元数据与追记"
      className={`flex flex-col bg-kb-surface md:min-h-0 md:overflow-hidden ${className}`}
    >
      <div className="flex flex-col gap-5 p-5 md:flex-1 md:overflow-y-auto">
        {/* 行内即改即存标题 */}
        <div className="grid gap-1">
          <div className="flex items-center justify-between text-[11px] text-kb-fg-faint">
            <span>{trashed ? '标题' : '标题（失焦或回车自动保存）'}</span>
            <span>
              {titleStatus === 'saving'
                ? '保存中…'
                : titleStatus === 'saved'
                  ? '已保存'
                  : titleStatus === 'error'
                    ? '保存失败'
                    : formatCaptureShortTime(detail.createdAt)}
            </span>
          </div>
          <Input
            aria-label="卡片标题"
            value={titleDraft}
            readOnly={trashed}
            placeholder={trashed ? copyTitle || '无自定义标题' : copyTitle || '添加标题…'}
            onFocus={() => onTitleFocusChange?.(true)}
            onCompositionStart={() => {
              titleComposing.current = true;
            }}
            onCompositionEnd={() => {
              titleComposing.current = false;
            }}
            onChange={event => onTitleChange(event.target.value)}
            onBlur={() => {
              onTitleFocusChange?.(false);
              onTitleBlur();
            }}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter' && !titleComposing.current && !isImeComposing(event)) {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            className="border-transparent bg-transparent px-1.5 text-[16px] font-medium hover:border-kb-line focus:border-kb-primary focus:bg-kb-surface"
          />
        </div>

        {/* 标签增删（区分手动标签与 AI 标签） */}
        <div className="grid gap-2">
          <div className="text-[12px] font-medium text-kb-fg-muted">标签</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {detail.tags.map(tag => (
              <span
                key={`${tag.origin}:${tag.name}`}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] ${
                  tag.origin === 'ai'
                    ? 'border-kb-primary/30 bg-kb-tint/65 text-kb-tint-fg'
                    : 'border-kb-line bg-kb-subtle text-kb-fg'
                }`}
              >
                {tag.origin === 'ai' && (
                  <Sparkles size={11} className="shrink-0 text-kb-primary" role="img" aria-label="AI 自动标签" />
                )}
                <span>#{tag.name}</span>
                {!trashed && (
                  <button
                    type="button"
                    disabled={tagBusy}
                    aria-label={`删除标签 ${tag.name}`}
                    onClick={() => onRemoveTag(tag.name)}
                    className="grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-fg-faint hover:bg-kb-fg/10 hover:text-kb-fg"
                  >
                    <X size={11} aria-hidden />
                  </button>
                )}
              </span>
            ))}
            {!trashed && (
              <div className="inline-flex items-center gap-1">
                <div className="relative">
                  <Hash
                    size={12}
                    className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-kb-fg-faint"
                    aria-hidden
                  />
                  <input
                    type="text"
                    aria-label="添加标签"
                    value={newTagInput}
                    disabled={tagBusy}
                    placeholder="添加标签"
                    list={existingTags.length ? 'capture-detail-tag-suggestions' : undefined}
                    onCompositionStart={() => {
                      tagComposing.current = true;
                    }}
                    onCompositionEnd={() => {
                      tagComposing.current = false;
                    }}
                    onChange={event => onNewTagInputChange(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !tagComposing.current && !isImeComposing(event)) {
                        event.preventDefault();
                        onAddTag(newTagInput);
                      }
                    }}
                    className="h-7 w-28 rounded-full border border-dashed border-kb-line bg-transparent pr-2.5 pl-6 text-[12px] text-kb-fg placeholder:text-kb-fg-faint focus:border-kb-primary focus:outline-none"
                  />
                  {existingTags.length > 0 && (
                    <datalist id="capture-detail-tag-suggestions">
                      {existingTags
                        .filter(tag => !existingTagSet.has(tag.toLocaleLowerCase()))
                        .map(tag => (
                          <option key={tag} value={tag} />
                        ))}
                    </datalist>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* AI 理解信息卡 */}
        <div className="rounded-kb-card border border-kb-line bg-kb-subtle/45 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onToggleEnrichment}
              className="inline-flex cursor-pointer appearance-none items-center gap-1.5 border-0 bg-transparent p-0 text-[12.5px] font-medium text-kb-fg"
            >
              <Sparkles size={13} className="text-kb-primary" aria-hidden />
              <span>AI 理解与摘要</span>
              <ChevronDown
                size={13}
                className={`text-kb-fg-faint transition-transform ${enrichmentExpanded ? 'rotate-180' : ''}`}
                aria-hidden
              />
            </button>
            {!trashed && (
              <Button size="sm" variant="ghost" disabled={actionBusy} onClick={onReEnrich}>
                <RefreshCw size={12} aria-hidden />
                重新理解
              </Button>
            )}
          </div>
          {enrichmentExpanded && (
            <div className="mt-2.5 grid gap-2 text-[12.5px] leading-relaxed text-kb-fg-muted">
              {detail.enrichment?.status === 'pending' && (
                <div className="flex items-center gap-1.5 text-kb-primary">
                  <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" aria-hidden />
                  <span>正在分析内容并生成摘要与标签…</span>
                </div>
              )}
              {detail.enrichment?.summary && <p className="text-kb-fg">{detail.enrichment.summary}</p>}
              {detail.enrichment?.imageCaption && (
                <div className="rounded-kb-control bg-kb-surface/80 p-2 text-[12px] text-kb-fg-muted">
                  <span className="font-medium text-kb-fg-faint">图片识别 / OCR：</span>
                  {detail.enrichment.imageCaption}
                </div>
              )}
              {detail.enrichment?.status === 'failed' && (
                <p className="text-kb-danger">
                  AI 理解失败{detail.enrichment.errorCode ? `（${detail.enrichment.errorCode}）` : ''}
                </p>
              )}
              {(!detail.enrichment ||
                (detail.enrichment.status === 'skipped' &&
                  !detail.enrichment.summary &&
                  !detail.enrichment.imageCaption)) && (
                <p className="text-kb-fg-faint">暂无 AI 摘要，可随时点击“重新理解”生成。</p>
              )}
              {detail.enrichment?.modelName && (
                <span className="text-[11px] text-kb-fg-faint">模型：{detail.enrichment.modelName}</span>
              )}
            </div>
          )}
        </div>

        {/* flomo 式时间线轻追记 */}
        <div className="grid gap-3">
          <div className="flex items-center justify-between text-[12px] font-medium text-kb-fg-muted">
            <span>追记时间线 ({detail.entries.length})</span>
          </div>

          {detail.entries.length > 0 ? (
            <ol className="relative grid gap-3 border-l border-kb-line pl-4">
              {detail.entries.map(entry => {
                const isEditing = editingEntryId === entry.id;
                return (
                  <li key={entry.id} data-capture-entry={entry.id} className="group/entry relative grid gap-1">
                    <span
                      aria-hidden
                      className="absolute top-1.5 -left-[20.5px] size-2 rounded-full border border-kb-surface bg-kb-primary/70"
                    />
                    <div className="flex items-center justify-between gap-2 text-[11px] text-kb-fg-faint">
                      <span>{formatCaptureShortTime(entry.createdAt)}</span>
                      {!trashed && !isEditing && (
                        <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover/entry:opacity-100 sm:group-focus-within/entry:opacity-100 pointer-coarse:opacity-100">
                          <button
                            type="button"
                            aria-label="编辑追记"
                            onClick={() => onStartEditEntry(entry.id, entry.body)}
                            className="cursor-pointer appearance-none rounded border-0 bg-transparent p-1 text-kb-fg-faint hover:bg-kb-subtle hover:text-kb-fg"
                          >
                            <Pencil size={12} aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label="删除追记"
                            disabled={entryBusy}
                            onClick={() => onDeleteEntry(entry.id)}
                            className="cursor-pointer appearance-none rounded border-0 bg-transparent p-1 text-kb-fg-faint hover:bg-kb-danger-tint hover:text-kb-danger"
                          >
                            <Trash2 size={12} aria-hidden />
                          </button>
                        </div>
                      )}
                    </div>
                    {isEditing ? (
                      <div className="grid gap-2">
                        <Textarea
                          aria-label="编辑追记内容"
                          rows={2}
                          value={editingEntryText}
                          onCompositionStart={() => {
                            editEntryComposing.current = true;
                          }}
                          onCompositionEnd={() => {
                            editEntryComposing.current = false;
                          }}
                          onChange={event => onEditingEntryTextChange(event.target.value)}
                          onKeyDown={event => {
                            if (
                              event.key === 'Enter' &&
                              !event.shiftKey &&
                              !editEntryComposing.current &&
                              !isImeComposing(event)
                            ) {
                              event.preventDefault();
                              onSaveEntryEdit(entry.id);
                            } else if (event.key === 'Escape' && !isImeComposing(event)) {
                              event.stopPropagation();
                              onCancelEditEntry();
                            }
                          }}
                          className="text-[13px] leading-relaxed"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <Button size="sm" variant="ghost" onClick={onCancelEditEntry}>
                            取消
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={entryBusy || !editingEntryText.trim()}
                            onClick={() => onSaveEntryEdit(entry.id)}
                          >
                            保存
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap text-[13px] leading-6 text-kb-fg">{entry.body}</p>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-[12.5px] text-kb-fg-faint">还没有追记，随时记下当下想法或延伸灵感。</p>
          )}
        </div>
      </div>

      {/* 底部常驻轻量追记输入框 */}
      {!trashed && (
        <div className="shrink-0 border-t border-kb-line bg-kb-bg/40 p-3.5">
          <div className="flex items-end gap-2 rounded-kb-card border border-kb-line bg-kb-surface px-3 py-2 focus-within:border-kb-primary">
            <Textarea
              aria-label="添加追记"
              rows={2}
              disabled={entryBusy}
              value={entryInput}
              placeholder="写一条追记…（Enter 发送，Shift+Enter 换行）"
              onCompositionStart={() => {
                entryComposing.current = true;
              }}
              onCompositionEnd={() => {
                entryComposing.current = false;
              }}
              onChange={event => onEntryInputChange(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !entryComposing.current && !isImeComposing(event)) {
                  event.preventDefault();
                  onAddEntry();
                }
              }}
              className="min-h-[42px] flex-1 resize-none border-0 bg-transparent p-0 text-[13px] leading-6 shadow-none focus-visible:ring-0"
            />
            <IconButton
              size="sm"
              variant="primary"
              label="发送追记"
              disabled={entryBusy || !entryInput.trim()}
              onClick={onAddEntry}
              icon={<SendHorizontal size={14} aria-hidden />}
            />
          </div>
        </div>
      )}
    </aside>
  );
}
