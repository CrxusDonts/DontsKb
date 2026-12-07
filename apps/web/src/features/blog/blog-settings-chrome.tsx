import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { Check, CircleUser, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import type { RefObject } from 'react';
import { InlineNotice } from '../../ui/inline-notice';
import type { BlogPostRecord, BlogSiteDraft, createBlogApi } from './blog-api';
import { BlogAvatar } from './blog-site-fields';
import { BlogSiteOverview } from './blog-site-overview';

export type BlogSiteStep = 'basic' | 'about' | 'preview' | 'complete';

export const blogSiteSteps = [
  { value: 'basic', label: '基本信息' },
  { value: 'about', label: '关于' },
  { value: 'preview', label: '预览' },
] as const;

export function BlogDepartureDialog({
  open,
  saving,
  onKeepEditing,
  onDiscardAndLeave,
  onSaveAndLeave,
}: {
  open: boolean;
  saving: boolean;
  onKeepEditing: () => void;
  onDiscardAndLeave: () => void;
  onSaveAndLeave: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen && !saving) onKeepEditing();
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>站点资料尚未保存</DialogTitle>
          <DialogDescription>保存草稿后可以离开，也可以继续编辑或放弃本次修改。</DialogDescription>
        </DialogHeader>
        <DialogFooter className="border-t border-kb-line pt-4">
          <Button variant="ghost" disabled={saving} onClick={onKeepEditing}>
            继续编辑
          </Button>
          <Button variant="ghost" disabled={saving} onClick={onDiscardAndLeave}>
            放弃并离开
          </Button>
          <Button variant="primary" disabled={saving} onClick={onSaveAndLeave}>
            保存草稿并离开
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BlogSettingsHeader({
  loaded,
  loading,
  dirty,
  revision,
  draft,
  origin,
  publicBlogUrl,
  copiedUrl,
  statusLabel,
  onCopyUrl,
  readOverview,
  overviewRevision,
}: {
  loaded: boolean;
  loading: boolean;
  dirty: boolean;
  revision: number;
  draft: BlogSiteDraft;
  origin: string | null;
  publicBlogUrl: string | null;
  copiedUrl: boolean;
  statusLabel: string;
  onCopyUrl: () => void;
  readOverview: ReturnType<typeof createBlogApi>['overview'];
  overviewRevision: number;
}) {
  return (
    <header
      className="kb-glass-panel mb-5 flex flex-col gap-4 rounded-kb-panel p-5 @2xl:flex-row @2xl:items-center @2xl:justify-between"
      aria-label="站点状态"
    >
      <div className="flex min-w-0 items-start gap-4">
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-0 bg-kb-well text-kb-ink-3">
          {loaded && draft.avatarAssetId ? (
            <BlogAvatar assetId={draft.avatarAssetId} iconSize={28} />
          ) : (
            <CircleUser size={28} aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="m-0 font-kb-ui text-[19px] font-semibold tracking-[-0.015em] text-kb-ink">
              {loaded ? draft.name || '个人博客' : '个人博客'}
            </p>
            {loaded && draft.role.trim() && <Badge tone="neutral">{draft.role.trim()}</Badge>}
          </div>
          {loaded && draft.tagline.trim() && (
            <p className="mt-1 mb-0 break-words text-[13px] text-kb-ink-2">{draft.tagline.trim()}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="break-all rounded-full border-0 bg-kb-well px-2.5 py-0.5 font-kb-mono text-[11.5px] text-kb-amber">
              {!loaded ? '读取站点配置后显示访问地址' : publicBlogUrl || origin || '博客地址尚未配置'}
            </span>
            {publicBlogUrl && (
              <>
                <Tooltip content={copiedUrl ? '已复制' : '复制博客地址'}>
                  <IconButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    label="复制博客地址"
                    icon={copiedUrl ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    onClick={onCopyUrl}
                  />
                </Tooltip>
                <Tooltip content="在新标签页打开公开博客">
                  <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-[11.5px] text-kb-ink-2">
                    <a href={publicBlogUrl} target="_blank" rel="noopener noreferrer">
                      访问博客
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  </Button>
                </Tooltip>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-2.5 border-0 border-t-[0.5px] border-solid border-kb-hairline pt-3 @2xl:items-end @2xl:border-t-0 @2xl:pt-0">
        <div className="inline-flex items-center gap-1.5 rounded-full border-0 bg-kb-well px-3 py-1 text-[12px] text-kb-ink-2">
          {loading ? (
            <Spinner />
          ) : (
            <span
              aria-hidden="true"
              className={cn(
                'size-2 rounded-full',
                !loaded ? 'bg-kb-danger' : dirty ? 'bg-kb-warning' : revision > 0 ? 'bg-kb-success' : 'bg-kb-ink-3',
              )}
            />
          )}
          <span>{statusLabel}</span>
        </div>
        <BlogSiteOverview read={readOverview} revision={overviewRevision} />
      </div>
    </header>
  );
}

export function BlogSiteStepper({
  step,
  busy,
  unknown,
  loaded,
  hasPreview,
  onMoveTo,
}: {
  step: BlogSiteStep;
  busy: boolean;
  unknown: boolean;
  loaded: boolean;
  hasPreview: boolean;
  onMoveTo: (step: BlogSiteStep) => void;
}) {
  const activeIndex = blogSiteSteps.findIndex(entry => entry.value === step);
  return (
    <nav aria-label="站点发布步骤" className="mb-5 flex flex-wrap items-center gap-2">
      {blogSiteSteps.map((item, index) => {
        const isActive = step === item.value;
        const isDone = activeIndex > index;
        return (
          <div key={item.value} className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                'h-8.5 gap-1.5 rounded-full border-0 px-3 text-[12.5px] transition-all sm:gap-2 sm:px-3.5',
                isActive
                  ? 'kb-glass-chrome font-semibold text-kb-ink'
                  : isDone
                    ? 'bg-kb-well/70 font-medium text-kb-ink hover:bg-kb-well'
                    : 'bg-transparent font-normal text-kb-ink-3',
              )}
              aria-current={isActive ? 'step' : undefined}
              disabled={
                busy ||
                unknown ||
                !loaded ||
                (item.value === 'about' && step === 'basic') ||
                (item.value === 'preview' && !hasPreview)
              }
              onClick={() => onMoveTo(item.value)}
            >
              <span
                className={cn(
                  'inline-flex size-5 items-center justify-center rounded-full text-[11px] font-semibold',
                  isActive
                    ? 'bg-kb-amber text-kb-on-solid'
                    : isDone
                      ? 'bg-kb-well text-kb-ink'
                      : 'bg-kb-well text-kb-ink-3',
                )}
                aria-hidden="true"
              >
                {index + 1}
              </span>
              {item.label}
            </Button>
            {index < blogSiteSteps.length - 1 && (
              <span className="hidden h-[0.5px] w-6 bg-kb-hairline sm:inline-block" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function BlogSettingsActionBar({
  tab,
  step,
  notice,
  noticeTone,
  unknown,
  hasPendingFlow,
  pendingWithdrawal,
  busy,
  busyLabel,
  dirty,
  loaded,
  revision,
  draftName,
  previewReady,
  resultButton,
  onRetryWithdraw,
  onMoveTo,
  onSaveDraft,
  onReload,
  onNext,
  onPrepare,
  onConfirm,
}: {
  tab: 'site' | 'posts' | 'tags' | 'shares';
  step: BlogSiteStep;
  notice: string;
  noticeTone: 'error' | 'success' | 'info';
  unknown: boolean;
  hasPendingFlow: boolean;
  pendingWithdrawal: BlogPostRecord | null;
  busy: boolean;
  busyLabel: string;
  dirty: boolean;
  loaded: boolean;
  revision: number;
  draftName: string;
  previewReady: boolean;
  resultButton: RefObject<HTMLButtonElement | null>;
  onRetryWithdraw: (post: BlogPostRecord) => void;
  onMoveTo: (step: BlogSiteStep) => void;
  onSaveDraft: () => void;
  onReload: () => void;
  onNext: () => void;
  onPrepare: () => void;
  onConfirm: () => void;
}) {
  const hasSiteBar = tab === 'site';
  const hasWithdrawRetry = Boolean(unknown && pendingWithdrawal);
  const hasBackgroundBusy = Boolean(busy && tab !== 'site');
  if (!notice && !hasWithdrawRetry && !hasSiteBar && !hasBackgroundBusy) {
    return null;
  }

  const siteStatusText = dirty
    ? '有未保存的修改'
    : step === 'preview'
      ? '核对预览后确认发布，公开站点才会更新'
      : revision > 0
        ? '资料已保存为草稿，博客尚未更新'
        : '填写资料后可保存草稿';

  return (
    <div
      className="pointer-events-none sticky bottom-0 z-20 mx-auto mt-auto w-full max-w-[980px] min-w-0 px-6 pt-2 pb-4 max-sm:px-4 max-sm:pb-3"
      data-blog-settings-actions
    >
      <div className="kb-glass-chrome pointer-events-auto min-w-0 rounded-kb-panel px-4 py-2.5 [--kb-elevation:var(--kb-shadow-overlay)] sm:px-5">
        {notice && (
          <div
            className={cn(hasWithdrawRetry || hasSiteBar || hasBackgroundBusy ? 'mb-2.5' : '')}
            data-blog-settings-notice
          >
            <InlineNotice tone={noticeTone}>
              <span>{notice}</span>
              {unknown && <p className="mt-1 mb-0">操作结果尚未确认，请沿用原请求重试。</p>}
            </InlineNotice>
          </div>
        )}
        {hasWithdrawRetry && pendingWithdrawal && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 flex-1 text-xs break-words text-kb-fg-muted [overflow-wrap:anywhere]">
              确认「{pendingWithdrawal.metadata.title}」的撤回结果
            </span>
            <Button
              aria-label={busy ? '正在确认撤回…' : undefined}
              variant="primary"
              aria-busy={busy}
              disabled={busy}
              onClick={() => onRetryWithdraw(pendingWithdrawal)}
            >
              重试撤回
            </Button>
          </div>
        )}
        {hasSiteBar && (
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            {step === 'complete' ? (
              <>
                <span className="min-w-0 truncate text-xs text-kb-fg-muted">站点公开版本已确认</span>
                <Button ref={resultButton} className="shrink-0" onClick={() => onMoveTo('basic')}>
                  继续编辑
                </Button>
              </>
            ) : unknown && hasPendingFlow ? (
              <>
                <span className="min-w-0 truncate text-xs text-kb-fg-muted">请先确认站点发布结果</span>
                <Button
                  aria-label={busy ? '正在确认站点发布…' : undefined}
                  variant="primary"
                  className="shrink-0"
                  aria-busy={busy}
                  disabled={busy}
                  onClick={onConfirm}
                >
                  重试并确认站点发布结果
                </Button>
              </>
            ) : (
              <>
                <div className={cn('min-w-0 items-center gap-1.5', dirty ? 'flex' : 'hidden sm:flex')}>
                  {dirty && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-kb-warning" />}
                  <p
                    className={cn(
                      'm-0 min-w-0 truncate text-xs leading-5',
                      dirty ? 'font-medium text-kb-warning' : 'text-kb-fg-muted',
                    )}
                  >
                    {siteStatusText}
                  </p>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
                  {step === 'about' && (
                    <Button variant="ghost" disabled={busy} onClick={() => onMoveTo('basic')}>
                      上一步
                    </Button>
                  )}
                  {step === 'preview' && (
                    <Button variant="ghost" disabled={busy || unknown} onClick={() => onMoveTo('about')}>
                      返回修改
                    </Button>
                  )}
                  {step !== 'preview' && (
                    <Button
                      busy={busy && busyLabel === '正在保存草稿…'}
                      aria-label={busy && busyLabel === '正在保存草稿…' ? busyLabel : undefined}
                      disabled={!loaded || busy || unknown || !dirty || !draftName.trim()}
                      onClick={onSaveDraft}
                    >
                      保存草稿
                    </Button>
                  )}
                  {step !== 'preview' && (
                    <Button
                      variant="ghost"
                      aria-label="重新读取"
                      className="max-sm:px-2"
                      disabled={busy || unknown}
                      onClick={onReload}
                    >
                      <RefreshCw size={15} aria-hidden="true" />
                      <span className="hidden sm:inline">重新读取</span>
                    </Button>
                  )}
                  {step === 'basic' ? (
                    <Button
                      variant="primary"
                      className="shrink-0"
                      disabled={!loaded || busy || unknown}
                      onClick={onNext}
                    >
                      下一步
                    </Button>
                  ) : step === 'about' ? (
                    <Button
                      aria-label={busy && busyLabel === '正在保存草稿并生成预览…' ? busyLabel : undefined}
                      variant="primary"
                      className="shrink-0"
                      busy={busy && busyLabel === '正在保存草稿并生成预览…'}
                      disabled={!loaded || busy || unknown}
                      onClick={onPrepare}
                    >
                      保存草稿并预览
                    </Button>
                  ) : (
                    <Button
                      aria-label={busy ? '正在确认站点发布…' : undefined}
                      variant="primary"
                      className="shrink-0"
                      aria-busy={busy}
                      disabled={busy || !previewReady || unknown}
                      onClick={onConfirm}
                    >
                      确认发布站点资料
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
        {hasBackgroundBusy && (
          <p role="status" className="m-0 text-xs text-kb-fg-muted">
            {busyLabel}
          </p>
        )}
      </div>
    </div>
  );
}
