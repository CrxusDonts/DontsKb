import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getPlatform } from '../../../platform/runtime';
import { formatLocalTimeHm } from '../../../ui/format-utils';
import { useMediaQuery } from '../../../ui/use-media-query';
import { useAccountId } from '../../auth/account-scope';
import { useReviewHost } from '../approval/review-host';
import { ReviewPanel } from '../approval/review-panel';
import type { PersonalAgentApi } from '../personal-agent-api';
import { McpAccessCard } from './mcp-access-card';
import { ProposalCard } from './proposal-card';
import { buildProposalArticleDiff } from './proposal-diff';
import { ProposalCheckpointGroupRow, ProposalInlineDocumentCard, ProposalReviewPortal } from './proposal-inline-views';
import { SystemActionCard } from './system-action-card';
import { useProposalActions } from './use-proposal-actions';
import { UserInputCard } from './user-input-card';

type Proposal = BackendComponents['schemas']['AgentProposal'];

type ProposalViewerProps = {
  workflow?: BackendComponents['schemas']['AgentTask']['workflow'];
  presentation?: 'dialog' | 'inline' | 'responsive';
  variant?: 'default' | 'checkpoint-group-row' | 'portal-only';
  resolvedTitle?: string | undefined;
  isOlderSameDocRevision?: boolean | undefined;
  deferDetailFetch?: boolean | undefined;
  renderPortal?: boolean | undefined;
  externalOpen?: boolean | undefined;
  onExternalClose?: (() => void) | undefined;
  onRequestInspect?: ((proposalId: string, trigger?: HTMLElement) => void) | undefined;
  initialRestored?: boolean | undefined;
  onRestored?: ((proposalId: string) => void) | undefined;
  onRestoreError?: ((proposalId: string, message: string) => void) | undefined;
  sourceCount?: number | undefined;
  onAdjust?: ((text: string) => void) | undefined;
  proposal: Proposal;
  api: PersonalAgentApi;
  scope: string;
  close: () => void;
  refresh: () => void;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
};

export function ProposalViewer(props: ProposalViewerProps) {
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const identity = JSON.stringify([origin, owner, props.scope, props.proposal.id]);
  const generation = useRef({ identity, epoch: 0 });
  if (generation.current.identity !== identity) {
    generation.current = { identity, epoch: generation.current.epoch + 1 };
  }
  const epoch = generation.current.epoch;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latest = useRef(props.proposal);
  latest.current = props.proposal;
  return (
    <ProposalViewerInstance
      key={identity}
      {...props}
      isCurrent={() => mounted.current && generation.current.epoch === epoch}
      canDispatch={digest =>
        mounted.current &&
        generation.current.epoch === epoch &&
        latest.current.status === 'pending' &&
        latest.current.digest === digest
      }
    />
  );
}

function ProposalViewerInstance({
  proposal,
  api,
  scope,
  close,
  refresh,
  beforeConfirm,
  presentation = 'dialog',
  variant = 'default',
  resolvedTitle,
  isOlderSameDocRevision = false,
  deferDetailFetch = false,
  renderPortal = true,
  externalOpen,
  onExternalClose,
  onRequestInspect,
  initialRestored = false,
  onRestored,
  onRestoreError,
  onAdjust,
  isCurrent,
  canDispatch,
  workflow,
}: ProposalViewerProps & { isCurrent: () => boolean; canDispatch: (digest: string) => boolean }) {
  const reviewHost = useReviewHost();
  const [localReview, setLocalReview] = useState(false);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const reviewFromMenu = useRef(false);
  const document = proposal.kind === 'document_edit' || proposal.kind === 'document_create';
  const wide = useMediaQuery('(min-width: 768px)', false);
  const inline =
    variant === 'checkpoint-group-row' ||
    variant === 'portal-only' ||
    presentation === 'inline' ||
    (presentation === 'responsive' && wide);
  const reviewOpen =
    document && inline ? (reviewHost ? reviewHost.selected === proposal.id : (externalOpen ?? localReview)) : false;
  const shouldFetchDetail = !deferDetailFetch || reviewOpen;
  const label =
    proposal.kind === 'mcp_access'
      ? '服务访问授权'
      : proposal.kind === 'user_input'
        ? '待你确认的问题'
        : proposal.kind === 'mcp_action'
          ? '服务操作提案'
          : proposal.kind === 'system_action'
            ? '系统操作提案'
            : proposal.kind === 'capture_note'
              ? '收集条目提案'
              : proposal.kind === 'document_create'
                ? '新建页面提案'
                : '文章修改提案';

  const {
    owner,
    origin,
    detail,
    setDetail,
    pending,
    error,
    busy,
    current,
    status,
    restoring,
    restored,
    restoreError,
    acknowledged,
    reload,
    decide,
    respond,
    handleRestoreCheckpoint,
  } = useProposalActions({
    proposal,
    api,
    scope,
    refresh,
    beforeConfirm,
    workflow,
    document,
    shouldFetchDetail,
    reviewHost,
    reviewTrigger,
    setLocalReview,
    initialRestored,
    onRestored,
    onRestoreError,
    isCurrent,
    canDispatch,
  });

  const inlineDiffStats = useMemo(
    () => (document ? buildProposalArticleDiff(detail, current.kind === 'document_create') : null),
    [document, detail, current.kind],
  );

  const adjustment =
    status === 'conflicted' && current.kind === 'document_edit'
      ? '请重新读取这篇文章的最新版本，保留其他改动，按原要求重新准备修改提案。'
      : '请调整：';

  if (document && inline) {
    const open = reviewOpen;
    const closeReview = (restoreFocus = true) => {
      if (reviewHost) reviewHost.close(restoreFocus);
      else if (onExternalClose) onExternalClose();
      else setLocalReview(false);
      if (restoreFocus) requestAnimationFrame(() => reviewTrigger.current?.focus({ preventScroll: true }));
    };
    const isAutoAppliedCheckpoint =
      current.kind === 'document_edit' &&
      current.status === 'applied' &&
      Boolean(current.autoApproved) &&
      current.baseRevision >= 1 &&
      Boolean(current.receipt);
    const formattedCheckpointTime = formatLocalTimeHm(current.updatedAt);
    const checkpointTitle = detail?.afterTitle || detail?.beforeTitle || resolvedTitle || current.summary;
    const requiresSplitVerification = Boolean(
      !detail ||
        detail.afterContent != null ||
        (detail.artifacts?.length ?? 0) > 0 ||
        (detail.warnings?.length ?? 0) > 0 ||
        workflow?.type === 'replace_article_diagram',
    );
    const review = (
      <ReviewPanel
        key={current.id}
        proposal={current}
        diagramBlockId={workflow?.type === 'replace_article_diagram' ? (workflow.blockId ?? undefined) : undefined}
        detail={detail}
        status={status}
        busy={busy}
        embeddedInWorkspace={Boolean(reviewHost?.isExternal)}
        onConfirm={() => void decide('confirm')}
        onReject={() => void decide('reject')}
        onAdjust={
          onAdjust
            ? () => {
                closeReview(false);
                requestAnimationFrame(() => onAdjust(adjustment));
              }
            : undefined
        }
        onVerify={() =>
          void (pending && proposal.status === 'pending' && current.status === 'pending'
            ? decide(pending.action)
            : reload())
        }
        onClose={closeReview}
        error={error}
        onReload={() => void reload()}
      />
    );
    if (variant === 'portal-only') {
      return <ProposalReviewPortal open={open} reviewHost={reviewHost} review={review} onClose={() => closeReview()} />;
    }
    const handleInspectClick = () => {
      if (onRequestInspect) {
        onRequestInspect(proposal.id, reviewTrigger.current ?? undefined);
        return;
      }
      if (reviewHost) reviewHost.open(proposal.id, reviewTrigger.current ?? undefined);
      else setLocalReview(true);
    };
    if (variant === 'checkpoint-group-row') {
      return (
        <>
          <ProposalCheckpointGroupRow
            proposalId={proposal.id}
            current={current}
            detail={detail}
            error={error}
            label={label}
            status={status}
            open={open}
            shouldFetchDetail={shouldFetchDetail}
            checkpointTitle={checkpointTitle}
            isOlderSameDocRevision={isOlderSameDocRevision}
            formattedCheckpointTime={formattedCheckpointTime}
            restoring={restoring}
            restored={restored}
            restoreError={restoreError}
            reviewTrigger={reviewTrigger}
            onInspectClick={handleInspectClick}
            onRestoreCheckpoint={() => void handleRestoreCheckpoint()}
          />
          {renderPortal && (
            <ProposalReviewPortal open={open} reviewHost={reviewHost} review={review} onClose={() => closeReview()} />
          )}
        </>
      );
    }
    return (
      <>
        <ProposalInlineDocumentCard
          proposalId={proposal.id}
          current={current}
          detail={detail}
          error={error}
          label={label}
          status={status}
          busy={busy}
          open={open}
          shouldFetchDetail={shouldFetchDetail}
          isAutoAppliedCheckpoint={isAutoAppliedCheckpoint}
          checkpointTitle={checkpointTitle}
          formattedCheckpointTime={formattedCheckpointTime}
          restoring={restoring}
          restored={restored}
          restoreError={restoreError}
          inlineDiffStats={inlineDiffStats}
          requiresSplitVerification={requiresSplitVerification}
          workflow={workflow}
          reviewHost={reviewHost}
          reviewTrigger={reviewTrigger}
          reviewFromMenu={reviewFromMenu}
          onInspectClick={handleInspectClick}
          onRestoreCheckpoint={() => void handleRestoreCheckpoint()}
          onOpenLocalReview={() => setLocalReview(true)}
          onConfirm={() => void decide('confirm')}
        />
        <ProposalReviewPortal open={open} reviewHost={reviewHost} review={review} onClose={() => closeReview()} />
      </>
    );
  }

  const content = (
    <>
      {current.kind === 'mcp_access' ? (
        <McpAccessCard
          api={api}
          scope={JSON.stringify([origin, owner, scope])}
          proposal={current}
          access={detail?.mcpAccess}
          status={status}
          busy={busy}
          canDispatch={canDispatch}
          onReject={() => void decide('reject')}
          onDecision={value => {
            if (!isCurrent()) return;
            setDetail(prev => (prev ? { ...prev, proposal: value } : prev));
            acknowledged(value, undefined);
          }}
        />
      ) : current.kind === 'user_input' ? (
        <UserInputCard
          proposal={current}
          detail={detail}
          status={status}
          busy={busy}
          onRespond={(skipped, answers) => void respond(skipped, answers)}
          onReject={() => void decide('reject')}
          onVerify={() => void reload()}
        />
      ) : current.kind === 'system_action' ? (
        <SystemActionCard
          proposal={current}
          detail={detail}
          status={status}
          busy={busy}
          onConfirm={() => void decide('confirm')}
          onReject={() => void decide('reject')}
          onVerify={() =>
            void (pending && proposal.status === 'pending' && current.status === 'pending'
              ? decide(pending.action)
              : reload())
          }
        />
      ) : (
        <ProposalCard
          proposal={current}
          detail={detail}
          status={status}
          busy={busy}
          onConfirm={() => void decide('confirm')}
          onReject={() => void decide('reject')}
          onAdjust={onAdjust ? () => onAdjust(adjustment) : undefined}
          onVerify={() =>
            void (pending && proposal.status === 'pending' && current.status === 'pending'
              ? decide(pending.action)
              : reload())
          }
        />
      )}
      {error && (
        <div className="px-3.5 pb-3 text-xs text-kb-danger">
          <p role="alert">{error}</p>
          {!detail && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void reload()}>
              重新读取
            </Button>
          )}
        </div>
      )}
    </>
  );

  return inline ? (
    <section
      data-proposal-id={proposal.id}
      data-location-ready={detail !== null || error !== null}
      tabIndex={-1}
      aria-label={label}
      role="region"
      data-state={status}
      className="@container/proposal w-full min-w-0 max-w-[580px] rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {content}
    </section>
  ) : (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent size="lg" aria-describedby={undefined} className="cuelark-agent @container/proposal p-0">
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {content}
      </DialogContent>
    </Dialog>
  );
}
