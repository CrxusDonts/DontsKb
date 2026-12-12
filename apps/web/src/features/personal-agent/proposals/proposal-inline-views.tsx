import type { BackendComponents } from '@dontskb/api-client';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { EyeIcon, FilePenLine, FileText, MoreHorizontal, RotateCcwIcon } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { useReviewHost } from '../approval/review-host';
import { Badge } from '../cuelark/badge';
import { Checkpoint } from '../cuelark/checkpoint';
import { AgentInternalLink } from '../navigation';
import { articleReceipt } from './document-receipt';
import type { ProposalDiffStats } from './proposal-diff';
import { DiffStatPills } from './proposal-diff-view';

type Proposal = BackendComponents['schemas']['AgentProposal'];
type ProposalDetail = BackendComponents['schemas']['AgentProposalDetail'];

export function ProposalReviewPortal({
  open,
  reviewHost,
  review,
  onClose,
}: {
  open: boolean;
  reviewHost: ReturnType<typeof useReviewHost>;
  review: ReactNode;
  onClose: () => void;
}) {
  return (
    <>
      {open && reviewHost?.target && createPortal(review, reviewHost.target)}
      {!reviewHost && (
        <Dialog
          open={open}
          onOpenChange={value => {
            if (!value) onClose();
          }}
        >
          <DialogContent size="xl" aria-describedby={undefined} className="cuelark-agent p-0">
            <DialogTitle className="sr-only">审阅文章</DialogTitle>
            {review}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function ProposalCheckpointGroupRow({
  proposalId,
  current,
  detail,
  error,
  label,
  status,
  open,
  shouldFetchDetail,
  checkpointTitle,
  isOlderSameDocRevision,
  formattedCheckpointTime,
  restoring,
  restored,
  restoreError,
  reviewTrigger,
  onInspectClick,
  onRestoreCheckpoint,
}: {
  proposalId: string;
  current: Proposal;
  detail: ProposalDetail | null;
  error: string | null;
  label: string;
  status: Proposal['status'];
  open: boolean;
  shouldFetchDetail: boolean;
  checkpointTitle: string;
  isOlderSameDocRevision: boolean;
  formattedCheckpointTime: string | undefined;
  restoring: boolean;
  restored: boolean;
  restoreError: string | null;
  reviewTrigger: RefObject<HTMLButtonElement | null>;
  onInspectClick: () => void;
  onRestoreCheckpoint: () => void;
}) {
  const rowTitleTooltip =
    current.summary && current.summary !== checkpointTitle
      ? `《${checkpointTitle}》· ${current.summary}`
      : `《${checkpointTitle}》`;

  return (
    <section
      data-proposal-id={proposalId}
      data-location-ready={!shouldFetchDetail || detail !== null || error !== null}
      tabIndex={-1}
      aria-label={label}
      role="region"
      data-state={status}
      data-reviewing={open ? 'true' : undefined}
      onBlur={event => {
        delete event.currentTarget.dataset.locationFocus;
      }}
      className={cn(
        'min-w-0 max-w-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring data-[location-focus=true]:focus:ring-2 data-[location-focus=true]:focus:ring-inset data-[location-focus=true]:focus:ring-kb-amber',
        open && 'bg-kb-accent-soft/35',
      )}
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-2.5 text-xs sm:flex-nowrap">
        <span title={rowTitleTooltip} className="min-w-0 flex-1 truncate font-medium text-kb-ink">
          《{checkpointTitle}》
        </span>
        {isOlderSameDocRevision && (
          <span className="shrink-0 rounded-full bg-kb-well px-2 py-0.5 text-[11px] text-kb-ink-3">较早修订</span>
        )}
        {formattedCheckpointTime && (
          <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-2">{formattedCheckpointTime}</span>
        )}
        <div className="flex shrink-0 items-center gap-1">
          <button
            ref={reviewTrigger}
            type="button"
            onClick={onInspectClick}
            className="relative inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 text-xs font-medium text-kb-ink-2 outline-none transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11"
          >
            <EyeIcon aria-hidden="true" className="size-3" />
            查看变更
          </button>
          <button
            type="button"
            onClick={onRestoreCheckpoint}
            disabled={restoring || restored}
            className="relative inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 text-xs font-medium text-kb-ink outline-none transition-colors hover:bg-kb-well focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11"
          >
            <RotateCcwIcon aria-hidden="true" className={cn('size-3', restoring && 'motion-safe:animate-spin')} />
            {restored ? '已恢复改前' : restoring ? '恢复中…' : '恢复改前'}
          </button>
        </div>
      </div>
      {restoreError && (
        <p role="alert" className="m-0 break-words [overflow-wrap:anywhere] px-3.5 pb-2.5 text-xs text-kb-danger">
          {restoreError}
        </p>
      )}
    </section>
  );
}

export function ProposalInlineDocumentCard({
  proposalId,
  current,
  detail,
  error,
  label,
  status,
  busy,
  open,
  shouldFetchDetail,
  isAutoAppliedCheckpoint,
  checkpointTitle,
  formattedCheckpointTime,
  restoring,
  restored,
  restoreError,
  inlineDiffStats,
  requiresSplitVerification,
  workflow,
  reviewHost,
  reviewTrigger,
  reviewFromMenu,
  onInspectClick,
  onRestoreCheckpoint,
  onOpenLocalReview,
  onConfirm,
}: {
  proposalId: string;
  current: Proposal;
  detail: ProposalDetail | null;
  error: string | null;
  label: string;
  status: Proposal['status'];
  busy: boolean;
  open: boolean;
  shouldFetchDetail: boolean;
  isAutoAppliedCheckpoint: boolean;
  checkpointTitle: string;
  formattedCheckpointTime: string | undefined;
  restoring: boolean;
  restored: boolean;
  restoreError: string | null;
  inlineDiffStats: ProposalDiffStats | null;
  requiresSplitVerification: boolean;
  workflow?: BackendComponents['schemas']['AgentTask']['workflow'];
  reviewHost: ReturnType<typeof useReviewHost>;
  reviewTrigger: RefObject<HTMLButtonElement | null>;
  reviewFromMenu: RefObject<boolean>;
  onInspectClick: () => void;
  onRestoreCheckpoint: () => void;
  onOpenLocalReview: () => void;
  onConfirm: () => void;
}) {
  if (isAutoAppliedCheckpoint) {
    return (
      <section
        data-proposal-id={proposalId}
        data-location-ready={!shouldFetchDetail || detail !== null || error !== null}
        tabIndex={-1}
        aria-label={label}
        role="region"
        data-state={status}
        data-reviewing={open ? 'true' : undefined}
        className="cuelark-agent w-full min-w-0 max-w-[580px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Checkpoint
          label={`已自动编辑《${checkpointTitle}》`}
          time={formattedCheckpointTime}
          restoring={restoring}
          restored={restored}
          error={restoreError}
          onInspect={onInspectClick}
          onRestore={onRestoreCheckpoint}
        />
      </section>
    );
  }

  return (
    <section
      data-proposal-id={proposalId}
      data-location-ready={detail !== null || error !== null}
      tabIndex={-1}
      aria-label={label}
      role="region"
      data-state={status}
      data-reviewing={open ? 'true' : undefined}
      onBlur={event => {
        delete event.currentTarget.dataset.locationFocus;
      }}
      className={cn(
        'kb-glass-panel w-full min-w-0 max-w-[580px] overflow-hidden text-sm text-kb-ink outline-none transition-shadow duration-(--kb-dur-fast) focus-visible:ring-2 focus-visible:ring-kb-ring data-[location-focus=true]:focus:ring-2',
        articleReceipt(current) && current.receipt ? 'rounded-[14px]' : 'rounded-[16px]',
        open && 'ring-1 ring-kb-amber/40',
      )}
    >
      {articleReceipt(current) && current.receipt ? (
        <div className="flex items-center gap-2 px-4 py-3.5">
          <AgentInternalLink
            href={`/documents/${encodeURIComponent(current.receipt.targetId)}`}
            aria-label={detail?.afterTitle || current.summary}
            className="group flex min-w-0 flex-1 items-center gap-3 rounded-kb-tile text-kb-ink no-underline outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
          >
            <FileText aria-hidden className="size-[18px] shrink-0 text-kb-ink-2" />
            <div className="min-w-0">
              <h3 className="m-0 truncate text-sm font-semibold group-hover:text-kb-amber">
                {detail?.afterTitle || current.summary}
              </h3>
              <p className="m-0 mt-0.5 text-xs text-kb-ink-2">
                {current.kind === 'document_create' ? '已创建文章' : '已保存修改'}
              </p>
            </div>
          </AgentInternalLink>
          {current.autoApproved ? (
            <Badge variant="warning" size="sm" className="shrink-0">
              Bypass
            </Badge>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton ref={reviewTrigger} label="文章操作" icon={<MoreHorizontal aria-hidden />} />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={event => {
                if (!reviewFromMenu.current) return;
                reviewFromMenu.current = false;
                event.preventDefault();
                reviewTrigger.current?.focus({ preventScroll: true });
                if (reviewHost) reviewHost.open(proposalId);
                else onOpenLocalReview();
              }}
            >
              <DropdownMenuItem
                onSelect={() => {
                  reviewFromMenu.current = true;
                }}
              >
                查看本次变更
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : (
        <div>
          <header className="flex flex-wrap items-center gap-2 border-b-[0.5px] border-kb-hairline px-4 py-3 text-[13px]">
            <FilePenLine aria-hidden className="size-4 shrink-0 text-kb-amber" />
            <h3 className="m-0 min-w-0 flex-1 break-words text-[14px] font-semibold text-kb-ink">
              {detail
                ? `${current.kind === 'document_create' ? '新建' : '修改'}《${current.kind === 'document_create' ? detail.afterTitle : detail.beforeTitle}》`
                : current.summary}
            </h3>
            <DiffStatPills stats={inlineDiffStats} />
            {status === 'pending' && (
              <span className="rounded-full bg-kb-warning-tint px-2 py-0.5 text-[11px] font-medium text-kb-warning">
                待确认
              </span>
            )}
          </header>
          <div className="space-y-2.5 px-4 py-3 text-[13px]">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="m-0 min-w-0 flex-1 text-kb-ink-2">{current.summary}</p>
              {current.kind === 'document_edit' && (
                <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-3">基于第 {current.baseRevision} 版</span>
              )}
            </div>
            {status === 'conflicted' && (
              <p role="alert" className="m-0 text-xs text-kb-warning">
                文章已更新，此次修改尚未保存。
              </p>
            )}
            {status === 'unknown' && (
              <p role="status" className="m-0 text-xs text-kb-danger">
                结果尚未确认，原操作已保留。
              </p>
            )}
            {status !== 'pending' && status !== 'unknown' && status !== 'conflicted' && (
              <p role="status" className="m-0 text-xs text-kb-fg-muted">
                {status === 'executing' && <Spinner className="me-1.5 align-middle" />}
                {status === 'expired'
                  ? '提案已过期'
                  : status === 'cancelled'
                    ? '提案已取消'
                    : status === 'rejected'
                      ? '提案已拒绝'
                      : '正在处理'}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button
                ref={reviewTrigger}
                size="sm"
                variant={
                  open ? 'secondary' : status === 'pending' && requiresSplitVerification ? 'primary' : 'secondary'
                }
                aria-pressed={open}
                className={cn(
                  open &&
                    'border-[0.5px] border-kb-amber/35 bg-kb-accent-soft text-kb-accent-fg hover:bg-kb-accent-soft',
                )}
                onClick={event => (reviewHost ? reviewHost.open(proposalId, event.currentTarget) : onOpenLocalReview())}
              >
                {open ? (
                  <>
                    <span
                      aria-hidden
                      className="inline-block size-1.5 rounded-full bg-kb-amber motion-safe:animate-pulse"
                    />
                    正在审阅
                  </>
                ) : status === 'pending' ? (
                  workflow?.type === 'replace_article_diagram' ? (
                    '审阅图表'
                  ) : current.kind === 'document_create' ? (
                    '预览文章'
                  ) : (
                    '查看差异'
                  )
                ) : (
                  '查看原提案'
                )}
              </Button>
              {status === 'pending' && !open && !requiresSplitVerification && (
                <Button size="sm" variant="primary" disabled={busy} onClick={onConfirm}>
                  确认保存
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      {error && !open && (
        <p role="alert" className="m-0 px-3.5 pb-3 text-xs text-kb-danger">
          {error}
        </p>
      )}
    </section>
  );
}
