import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { DraftStore } from '../../documents/editing/draft-store';
import { type ApprovalDecision, decisionRecord } from '../approval/approval-decision';
import type { useReviewHost } from '../approval/review-host';
import { publishAgentWrite } from '../approval/write-recovery';
import type { PersonalAgentApi } from '../personal-agent-api';
import { invalidateSystemActionCaches } from './system-action-refresh';

const approvalDrafts = new DraftStore();
type Proposal = BackendComponents['schemas']['AgentProposal'];

export interface UseProposalActionsOptions {
  proposal: Proposal;
  api: PersonalAgentApi;
  scope: string;
  refresh: () => void;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  workflow?: BackendComponents['schemas']['AgentTask']['workflow'];
  document: boolean;
  shouldFetchDetail: boolean;
  reviewHost: ReturnType<typeof useReviewHost>;
  reviewTrigger: RefObject<HTMLButtonElement | null>;
  setLocalReview: (open: boolean) => void;
  initialRestored: boolean;
  onRestored?: ((proposalId: string) => void) | undefined;
  onRestoreError?: ((proposalId: string, message: string) => void) | undefined;
  isCurrent: () => boolean;
  canDispatch: (digest: string) => boolean;
}

export function useProposalActions({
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
}: UseProposalActionsOptions) {
  const cache = useQueryClient();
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
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState(initialRestored);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const current =
    detail?.proposal &&
    (proposal.status === 'pending' || (detail.proposal.status === 'applied' && detail.proposal.receipt))
      ? detail.proposal
      : proposal;

  useEffect(() => {
    if (!shouldFetchDetail) return;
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
  }, [api, proposal.id, proposal.status, shouldFetchDetail]);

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
      if (value.kind === 'document_create' && value.receipt) {
        void cache.invalidateQueries({ queryKey: queryKeys.documents.tree });
      } else if (value.kind === 'capture_note' && value.status === 'applied') {
        void cache.invalidateQueries({ queryKey: queryKeys.captures.root });
      } else if (value.kind === 'system_action' && value.status === 'applied') {
        invalidateSystemActionCaches(cache, {
          domain: detail?.systemAction?.domain,
          action: detail?.systemAction?.action,
          targetId: value.receipt?.targetId ?? value.targetId,
          targetRef: detail?.systemAction?.targetRef,
          operationId: value.id,
          origin,
          owner,
        });
      }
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
      } catch (err) {
        if (!canDispatch(current.digest)) return;
        setError(err instanceof Error ? err.message : '目标文章尚未安全保存。');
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

  async function handleRestoreCheckpoint() {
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
      onRestored?.(proposal.id);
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
      const message =
        err instanceof BackendApiError && err.status === 409
          ? '文章在自动编辑后已被修改，无法直接恢复到改前版本。请进入文章版本历史手动对比恢复。'
          : err instanceof Error
            ? err.message
            : '恢复改前版本失败，请稍后重试。';
      setRestoreError(message);
      onRestoreError?.(proposal.id, message);
    } finally {
      if (isCurrent()) setRestoring(false);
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

  return {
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
  };
}
