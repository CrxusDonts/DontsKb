import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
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
import { useQueryClient } from '@tanstack/react-query';
import { FilePenLine, FileText, MoreHorizontal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { queryKeys } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { DraftStore } from '../../documents/editing/draft-store';
import { type ApprovalDecision, decisionRecord } from '../approval/approval-decision';
import { useReviewHost } from '../approval/review-host';
import { ReviewPanel } from '../approval/review-panel';
import { publishAgentWrite } from '../approval/write-recovery';
import { Badge } from '../cuelark/badge';
import { Checkpoint } from '../cuelark/checkpoint';
import type { PersonalAgentApi } from '../personal-agent-api';
import { articleReceipt } from './document-receipt';
import { McpAccessCard } from './mcp-access-card';
import { ProposalCard } from './proposal-card';
import { proposalDiffStats } from './proposal-diff';
import { DiffStatPills } from './proposal-diff-view';
import { UserInputCard } from './user-input-card';

const approvalDrafts = new DraftStore();
type Proposal = BackendComponents['schemas']['AgentProposal'];
type ProposalViewerProps = {
  workflow?: BackendComponents['schemas']['AgentTask']['workflow'];
  presentation?: 'dialog' | 'inline' | 'responsive';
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
  onAdjust,
  isCurrent,
  canDispatch,
  workflow,
}: ProposalViewerProps & { isCurrent: () => boolean; canDispatch: (digest: string) => boolean }) {
  const cache = useQueryClient();
  const reviewHost = useReviewHost();
  const [localReview, setLocalReview] = useState(false);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const reviewFromMenu = useRef(false);
  const document = proposal.kind === 'document_edit' || proposal.kind === 'document_create';
  const wide = useSyncExternalStore(
    listen => {
      const query = window.matchMedia?.('(min-width: 768px)');
      query?.addEventListener('change', listen);
      return () => query?.removeEventListener('change', listen);
    },
    () => window.matchMedia?.('(min-width: 768px)').matches ?? false,
    () => false,
  );
  const inline = presentation === 'inline' || (presentation === 'responsive' && wide);
  const label =
    proposal.kind === 'mcp_access'
      ? '服务访问授权'
      : proposal.kind === 'user_input'
        ? '待你确认的问题'
        : proposal.kind === 'mcp_action'
          ? '服务操作提案'
          : proposal.kind === 'capture_note'
            ? '收集条目提案'
            : proposal.kind === 'document_create'
              ? '新建页面提案'
              : '文章修改提案';
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const key = JSON.stringify(['dontskb:agent-approval:v1', scope, proposal.id]);
  const respondKey = key + ':respond';
  const [detail, setDetail] = useState<Awaited<ReturnType<PersonalAgentApi['proposal']>> | null>(null);
  const [pending, setPending] = useState<ApprovalDecision | null>(() => {
    try {
      const saved = localStorage.getItem(key);
      if (!saved) return null;
      const value: unknown = JSON.parse(saved);
      if (
        typeof value !== 'object' ||
        value === null ||
        !('action' in value) ||
        !['confirm', 'reject'].includes(String(value.action))
      )
        return null;
      return decisionRecord(saved, value.action as ApprovalDecision['action'], proposal.digest);
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current =
    detail?.proposal &&
    (proposal.status === 'pending' || (detail.proposal.status === 'applied' && detail.proposal.receipt))
      ? detail.proposal
      : proposal;
  useEffect(() => {
    let active = true;
    void api
      .proposal(proposal.id)
      .then(value => {
        if (active && isCurrent())
          setDetail(previous => (previous?.proposal.receipt && !value.proposal.receipt ? previous : value));
      })
      .catch(() => {
        if (active && isCurrent()) setError('未能读取完整提案，请重新读取。');
      });
    return () => {
      active = false;
    };
  }, [api, proposal.id, proposal.status]);
  function acknowledged(value: Proposal, reviewSession: number | undefined, decision = pending) {
    const settled =
      ['rejected', 'expired', 'cancelled', 'conflicted'].includes(value.status) ||
      (value.status === 'applied' && !!value.receipt);
    if (document && value.status === 'applied' && value.receipt) {
      if (reviewHost && reviewSession !== undefined) reviewHost.closeIfCurrent(proposal.id, reviewSession);
      else if (!reviewHost) {
        setLocalReview(false);
        requestAnimationFrame(() => reviewTrigger.current?.focus({ preventScroll: true }));
      }
    }
    if (document && owner && decision?.action === 'confirm' && settled)
      publishAgentWrite(origin, owner, value.receipt?.targetId ?? value.targetId, {
        operationId: value.id,
        status: value.status === 'applied' ? 'applied' : 'finished',
      });
    if (settled) {
      localStorage.removeItem(key);
      localStorage.removeItem(respondKey);
      setPending(null);
      setError(null);
    }
    if (value.status !== 'pending') {
      refresh();
      if (value.kind === 'document_create' && value.receipt)
        void cache.invalidateQueries({ queryKey: queryKeys.documents.tree });
    }
  }
  useEffect(() => {
    if (!pending || !isCurrent()) return;
    const terminal =
      ['rejected', 'expired', 'cancelled', 'conflicted'].includes(proposal.status) ||
      (proposal.status === 'applied' && !!proposal.receipt);
    if (terminal) acknowledged(proposal, reviewHost?.session);
  }, [proposal.status, proposal.receipt, pending, key]);
  async function reload(decision = pending, reviewSession = reviewHost?.session) {
    setBusy(true);
    setError(null);
    try {
      if (decision) await api.operation(decision.operationId).catch(() => null);
      const value = await api.proposal(proposal.id);
      if (!isCurrent()) return;
      setDetail(value);
      acknowledged(value.proposal, reviewSession, decision);
      if (decision && value.proposal.status === 'pending')
        setError('尚无正式回执。可按原操作重试；不会重新生成写入指令。');
    } catch {
      setError('结果仍待核实。请保留原操作并稍后重试。');
    } finally {
      setBusy(false);
    }
  }
  async function decide(action: ApprovalDecision['action']) {
    const reviewSession = reviewHost?.session;
    setBusy(true);
    setError(null);
    if (current.kind === 'document_edit' && action === 'confirm' && !pending) {
      try {
        if (beforeConfirm && !(await beforeConfirm(current.targetId))) throw new Error('目标文章尚未安全保存。');
        if (!canDispatch(current.digest)) return;
        if (await approvalDrafts.get(current.targetId))
          throw new Error('目标文章有本地草稿，请先打开文章并保存或处理冲突。');
        if (!canDispatch(current.digest)) return;
      } catch (error) {
        if (!canDispatch(current.digest)) return;
        setError(error instanceof Error ? error.message : '目标文章尚未安全保存。');
        setBusy(false);
        return;
      }
    }
    let dispatched: ApprovalDecision | undefined;
    try {
      if (!canDispatch(current.digest)) return;
      const record = decisionRecord(localStorage.getItem(key), action, current.digest);
      localStorage.setItem(key, JSON.stringify(record));
      setPending(record);
      if (current.kind === 'document_edit' && action === 'confirm') {
        if (!owner) throw new Error('账号尚未就绪。');
        publishAgentWrite(origin, owner, current.targetId, { operationId: current.id, status: 'pending' });
      }
      dispatched = record;
      const result = await api.decide(current.id, action, record.operationId, record.digest);
      if (!isCurrent()) return;
      if (
        document &&
        action === 'confirm' &&
        owner &&
        (['rejected', 'expired', 'cancelled', 'conflicted'].includes(result.status) ||
          (result.status === 'applied' && !!result.receipt))
      )
        publishAgentWrite(origin, owner, result.receipt?.targetId ?? result.targetId, {
          operationId: result.id,
          status: result.status === 'applied' ? 'applied' : 'finished',
        });
      acknowledged(result, reviewSession);
      setDetail(value =>
        value?.proposal.receipt && !result.receipt ? value : value ? { ...value, proposal: result } : value,
      );
    } catch {
      if (!canDispatch(current.digest)) return;
      if (workflow && dispatched) {
        await reload(dispatched, reviewSession);
        return;
      }
      setError('审批结果尚未确认，原操作已保留。请核实结果或按原操作重试。');
    } finally {
      setBusy(false);
    }
  }
  async function respond(skipped: boolean, answers: BackendComponents['schemas']['AgentUserInputAnswer'][]) {
    const reviewSession = reviewHost?.session;
    setBusy(true);
    setError(null);
    try {
      if (!canDispatch(current.digest)) return;
      const payloadKey = JSON.stringify({ digest: current.digest, skipped, answers });
      let operationId: string | null = null;
      try {
        const saved = localStorage.getItem(respondKey);
        if (saved) {
          const parsed = JSON.parse(saved) as { operationId?: unknown; payloadKey?: unknown };
          if (
            typeof parsed.operationId === 'string' &&
            /^[0-9a-f-]{36}$/i.test(parsed.operationId) &&
            parsed.payloadKey === payloadKey
          ) {
            operationId = parsed.operationId;
          }
        }
      } catch {
        operationId = null;
      }
      if (!operationId) {
        operationId = crypto.randomUUID();
        localStorage.setItem(respondKey, JSON.stringify({ operationId, payloadKey }));
      }
      const result = await api.respond(current.id, operationId, current.digest, skipped, answers);
      if (!isCurrent()) return;
      acknowledged(result, reviewSession);
      setDetail(value => {
        if (!value) return value;
        const nextProposal = value.proposal.receipt && !result.receipt ? value.proposal : result;
        const nextUserInput =
          value.userInput && result.status === 'applied' && !value.userInput.response
            ? {
                ...value.userInput,
                response: {
                  skipped,
                  answers: skipped ? [] : answers,
                  respondedAt: new Date().toISOString(),
                },
              }
            : value.userInput;
        return { ...value, proposal: nextProposal, userInput: nextUserInput };
      });
      void api
        .proposal(current.id)
        .then(fresh => {
          if (isCurrent())
            setDetail(previous => (previous?.proposal.receipt && !fresh.proposal.receipt ? previous : fresh));
        })
        .catch(() => {});
    } catch {
      if (!canDispatch(current.digest)) return;
      setError('未能提交你的回复，请重试。');
    } finally {
      setBusy(false);
    }
  }
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const remaining = Date.parse(current.expiresAt) - Date.now();
    if (current.status !== 'pending' || remaining <= 0) return;
    const timeout = setTimeout(() => setNow(Date.now()), Math.min(remaining, 86400000));
    return () => clearTimeout(timeout);
  }, [current.status, current.expiresAt, now]);
  const status =
    pending &&
    (['pending', 'executing', 'unknown'].includes(current.status) || (current.status === 'applied' && !current.receipt))
      ? busy
        ? 'executing'
        : 'unknown'
      : current.status === 'pending' && Date.parse(current.expiresAt) <= now
        ? 'expired'
        : current.status;
  const inlineDiffStats = useMemo(() => {
    if (!document || !detail) return null;
    const isCreate = current.kind === 'document_create';
    const before = isCreate ? '' : `# ${detail.beforeTitle}\n\n${detail.beforeMarkdown}`;
    const after = `# ${detail.afterTitle}\n\n${detail.afterMarkdown}`;
    return proposalDiffStats(before, after);
  }, [document, detail, current.kind]);

  if (document && inline) {
    const [restoring, setRestoring] = useState(false);
    const [restored, setRestored] = useState(false);
    const [restoreError, setRestoreError] = useState<string | null>(null);
    const open = reviewHost ? reviewHost.selected === proposal.id : localReview;
    const closeReview = (restoreFocus = true) => {
      if (reviewHost) reviewHost.close(restoreFocus);
      else setLocalReview(false);
      if (restoreFocus) requestAnimationFrame(() => reviewTrigger.current?.focus({ preventScroll: true }));
    };
    const isAutoAppliedCheckpoint =
      current.kind === 'document_edit' &&
      current.status === 'applied' &&
      Boolean(current.autoApproved) &&
      current.baseRevision >= 1 &&
      Boolean(current.receipt);
    const handleRestoreCheckpoint = async () => {
      if (!current.receipt || restoring || restored) return;
      setRestoring(true);
      setRestoreError(null);
      try {
        if (beforeConfirm && !(await beforeConfirm(current.targetId))) {
          throw new Error('目标文章尚未安全保存，请先保存后再恢复。');
        }
        if (await approvalDrafts.get(current.targetId)) {
          throw new Error('目标文章有未提交本地草稿，请先打开文章保存或丢弃草稿。');
        }
        await api.restoreDocumentVersion(current.receipt.targetId, current.baseRevision, current.receipt.revision);
        if (!isCurrent()) return;
        setRestored(true);
        if (owner) {
          publishAgentWrite(origin, owner, current.receipt.targetId, {
            operationId: `restore-${current.id}`,
            status: 'applied',
          });
        }
        void cache.invalidateQueries({ queryKey: queryKeys.documents.detail(current.receipt.targetId) });
        void cache.invalidateQueries({ queryKey: queryKeys.documents.versions(current.receipt.targetId) });
        void cache.invalidateQueries({ queryKey: queryKeys.documents.tree });
        refresh();
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof BackendApiError && err.status === 409) {
          setRestoreError('文章在自动编辑后已被修改，无法直接恢复到改前版本。请进入文章版本历史手动对比恢复。');
        } else {
          setRestoreError(err instanceof Error ? err.message : '恢复改前版本失败，请稍后重试。');
        }
      } finally {
        if (isCurrent()) setRestoring(false);
      }
    };
    const formattedCheckpointTime = current.updatedAt
      ? new Date(current.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      : undefined;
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
                requestAnimationFrame(() => onAdjust('请调整：'));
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
    if (isAutoAppliedCheckpoint) {
      return (
        <>
          <section
            data-proposal-id={proposal.id}
            data-location-ready={detail !== null || error !== null}
            tabIndex={-1}
            aria-label={label}
            role="region"
            data-state={status}
            data-reviewing={open ? 'true' : undefined}
            className="cuelark-agent my-2.5 min-w-0 max-w-[580px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Checkpoint
              label={`已自动编辑《${detail?.afterTitle || detail?.beforeTitle || current.summary}》`}
              time={formattedCheckpointTime}
              restoring={restoring}
              restored={restored}
              error={restoreError}
              onInspect={() => {
                if (reviewHost) reviewHost.open(proposal.id, reviewTrigger.current ?? undefined);
                else setLocalReview(true);
              }}
              onRestore={() => void handleRestoreCheckpoint()}
            />
          </section>
          {open && reviewHost?.target && createPortal(review, reviewHost.target)}
          {!reviewHost && (
            <Dialog
              open={open}
              onOpenChange={value => {
                if (!value) closeReview();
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
    return (
      <>
        <section
          data-proposal-id={proposal.id}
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
            'my-3 min-w-0 max-w-[580px] overflow-hidden rounded-[16px] bg-kb-surface text-sm text-kb-fg outline-none transition-all duration-(--kb-dur-fast) focus-visible:ring-2 focus-visible:ring-kb-ring data-[location-focus=true]:focus:ring-2',
            open ? 'shadow-kb-surface ring-1 ring-kb-primary/30' : 'shadow-kb-card hover:shadow-kb-surface',
          )}
        >
          {articleReceipt(current) && current.receipt ? (
            <div className="flex items-center gap-2 p-3.5">
              <a
                href={`/documents/${encodeURIComponent(current.receipt.targetId)}`}
                aria-label={detail?.afterTitle || current.summary}
                className="group flex min-w-0 flex-1 items-center gap-3 rounded-kb-control text-kb-fg no-underline outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-kb-control bg-kb-subtle text-kb-fg-muted">
                  <FileText aria-hidden className="size-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="m-0 truncate text-sm font-medium group-hover:text-kb-accent">
                    {detail?.afterTitle || current.summary}
                  </h3>
                  <p className="m-0 mt-0.5 text-xs text-kb-fg-muted">
                    {current.kind === 'document_create' ? '已创建文章' : '已保存修改'}
                  </p>
                </div>
              </a>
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
                    if (reviewHost) reviewHost.open(proposal.id);
                    else setLocalReview(true);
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
              <header className="flex flex-wrap items-center gap-2 border-b border-kb-line/60 px-4 py-3 text-[13px]">
                <FilePenLine aria-hidden className="size-4 shrink-0 text-kb-accent" />
                <h3 className="m-0 min-w-0 flex-1 break-words text-[13.5px] font-semibold text-kb-fg">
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
                  <p className="m-0 min-w-0 flex-1 text-kb-fg-muted">{current.summary}</p>
                  {current.kind === 'document_edit' && (
                    <span className="shrink-0 text-[11px] tabular-nums text-kb-fg-faint">
                      基于第 {current.baseRevision} 版
                    </span>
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
                      : status === 'rejected' || status === 'cancelled'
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
                    className={cn(open && 'border-kb-primary/40 bg-kb-tint text-kb-tint-fg hover:bg-kb-tint')}
                    onClick={event =>
                      reviewHost ? reviewHost.open(proposal.id, event.currentTarget) : setLocalReview(true)
                    }
                  >
                    {open ? (
                      <>
                        <span
                          aria-hidden
                          className="inline-block size-1.5 rounded-full bg-kb-accent motion-safe:animate-pulse"
                        />
                        正在右侧审阅
                      </>
                    ) : status === 'pending' ? (
                      workflow?.type === 'replace_article_diagram' ? (
                        '审阅图表'
                      ) : (
                        '查看差异'
                      )
                    ) : (
                      '查看原提案'
                    )}
                  </Button>
                  {status === 'pending' && !open && !requiresSplitVerification && (
                    <Button size="sm" variant="primary" disabled={busy} onClick={() => void decide('confirm')}>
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
        {open && reviewHost?.target && createPortal(review, reviewHost.target)}
        {!reviewHost && (
          <Dialog
            open={open}
            onOpenChange={value => {
              if (!value) closeReview();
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
      ) : (
        <ProposalCard
          proposal={current}
          detail={detail}
          status={status}
          busy={busy}
          onConfirm={() => void decide('confirm')}
          onReject={() => void decide('reject')}
          onAdjust={onAdjust ? () => onAdjust('请调整：') : undefined}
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
      className="@container/proposal my-3 min-w-0 max-w-[580px] rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
