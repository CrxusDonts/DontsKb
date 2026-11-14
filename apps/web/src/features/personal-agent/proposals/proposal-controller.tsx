import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { DraftStore } from '../../documents/editing/draft-store';
import { documentTreeQueryKey } from '../../documents/creation/use-create-page';
import { type ApprovalDecision, decisionRecord } from '../approval/approval-decision';
import type { PersonalAgentApi } from '../personal-agent-api';
import { publishAgentWrite } from '../approval/write-recovery';
import { ProposalCard } from './proposal-card';

const approvalDrafts = new DraftStore();
type Proposal = BackendComponents['schemas']['AgentProposal'];
export function ProposalViewer({
  proposal,
  api,
  scope,
  close,
  refresh,
  beforeConfirm,
  presentation = 'dialog',
  onAdjust,
}: {
  presentation?: 'dialog' | 'inline' | 'responsive';
  sourceCount?: number | undefined;
  onAdjust?: ((text: string) => void) | undefined;
  proposal: Proposal;
  api: PersonalAgentApi;
  scope: string;
  close: () => void;
  refresh: () => void;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
}) {
  const cache = useQueryClient();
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
  const panel = useRef<HTMLElement | null>(null);
  const label =
    proposal.kind === 'mcp_action'
      ? '服务操作提案'
      : proposal.kind === 'capture_note'
        ? '收集条目提案'
        : proposal.kind === 'document_create'
          ? '新建页面提案'
          : '文章修改提案';
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const key = JSON.stringify(['dontskb:agent-approval:v1', scope, proposal.id]);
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
  const reconcileKey = key + ':reconcile';
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = detail?.proposal ?? proposal;
  useEffect(() => {
    let active = true;
    void api
      .proposal(proposal.id)
      .then(value => {
        if (active) setDetail(previous => (previous?.proposal.receipt && !value.proposal.receipt ? previous : value));
      })
      .catch(() => {
        if (active) setError('未能读取完整提案，请重新读取。');
      });
    return () => {
      active = false;
    };
  }, [api, proposal.id, proposal.status]);
  function acknowledged(value: Proposal) {
    if (
      document &&
      owner &&
      pending?.action === 'confirm' &&
      value.status !== 'pending' &&
      (value.kind !== 'document_create' || value.receipt)
    )
      publishAgentWrite(origin, owner, value.receipt?.targetId ?? value.targetId, {
        operationId: value.id,
        status: value.status === 'applied' ? 'applied' : 'finished',
      });
    if (value.status !== 'pending') {
      localStorage.removeItem(key);
      setPending(null);
    }
    if (value.status !== 'pending') {
      refresh();
      if (value.kind === 'document_create' && value.receipt)
        void cache.invalidateQueries({ queryKey: documentTreeQueryKey });
    }
  }
  async function reload() {
    setBusy(true);
    setError(null);
    try {
      if (pending) await api.operation(pending.operationId).catch(() => null);
      const value = await api.proposal(proposal.id);
      setDetail(value);
      acknowledged(value.proposal);
      if (pending && value.proposal.status === 'pending')
        setError('尚无正式回执。可按原操作重试；不会重新生成写入指令。');
    } catch {
      setError('结果仍待核实。请保留原操作并稍后重试。');
    } finally {
      setBusy(false);
    }
  }
  async function decide(action: ApprovalDecision['action']) {
    setBusy(true);
    setError(null);
    if (current.kind === 'document_edit' && action === 'confirm' && !pending) {
      try {
        if (beforeConfirm && !(await beforeConfirm(current.targetId))) throw new Error('目标文章尚未安全保存。');
        if (await approvalDrafts.get(current.targetId))
          throw new Error('目标文章有本地草稿，请先打开文章并保存或处理冲突。');
      } catch (error) {
        setError(error instanceof Error ? error.message : '目标文章尚未安全保存。');
        setBusy(false);
        return;
      }
    }
    try {
      const record = decisionRecord(localStorage.getItem(key), action, current.digest);
      localStorage.setItem(key, JSON.stringify(record));
      setPending(record);
      if (current.kind === 'document_edit' && action === 'confirm') {
        if (!owner) throw new Error('账号尚未就绪。');
        publishAgentWrite(origin, owner, current.targetId, { operationId: current.id, status: 'pending' });
      }
      const result = await api.decide(current.id, action, record.operationId, record.digest);
      if (
        document &&
        action === 'confirm' &&
        owner &&
        result.status !== 'pending' &&
        (result.kind !== 'document_create' || result.receipt)
      )
        publishAgentWrite(origin, owner, result.receipt?.targetId ?? result.targetId, {
          operationId: result.id,
          status: result.status === 'applied' ? 'applied' : 'finished',
        });
      acknowledged(result);
      setDetail(value =>
        value?.proposal.receipt && !result.receipt ? value : value ? { ...value, proposal: result } : value,
      );
    } catch {
      setError('审批结果尚未确认，原操作已保留。请核实结果或按原操作重试。');
    } finally {
      setBusy(false);
    }
  }
  async function reconcile() {
    setBusy(true);
    setError(null);
    try {
      const stored = localStorage.getItem(reconcileKey);
      const intent = stored
        ? (JSON.parse(stored) as { operationId: string; digest: string })
        : { operationId: crypto.randomUUID(), digest: current.digest };
      if (intent.digest !== current.digest || !/^[0-9a-f-]{36}$/i.test(intent.operationId))
        throw new Error('原核实操作无效');
      localStorage.setItem(reconcileKey, JSON.stringify(intent));
      const result = await api.reconcile(current.id, intent.operationId, intent.digest);
      localStorage.removeItem(reconcileKey);
      setDetail(value =>
        value?.proposal.receipt && !result.receipt ? value : value ? { ...value, proposal: result } : value,
      );
      refresh();
    } catch {
      setError('核实请求尚未确认，原操作号已保留。不会重新发送写入。');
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
  const status = pending
    ? busy
      ? 'executing'
      : 'unknown'
    : current.status === 'pending' && Date.parse(current.expiresAt) <= now
      ? 'expired'
      : current.status;
  const content = (
    <>
      <ProposalCard
        proposal={current}
        detail={detail}
        status={status}
        busy={busy}
        onConfirm={() => void decide('confirm')}
        onReject={() => void decide('reject')}
        onAdjust={onAdjust ? () => onAdjust('请调整：') : undefined}
        onVerify={() =>
          void (pending ? decide(pending.action) : current.kind === 'mcp_action' ? reconcile() : reload())
        }
      />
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
      ref={panel}
      data-proposal-id={proposal.id}
      data-location-ready={detail !== null || error !== null}
      tabIndex={-1}
      aria-label={label}
      role="region"
      data-state={status}
      className="@container/proposal my-3 min-w-0 overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface text-kb-fg outline-none focus-visible:ring-2 focus-visible:ring-kb-primary"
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
      <DialogContent size="lg" aria-describedby={undefined} className="@container/proposal p-0">
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {content}
      </DialogContent>
    </Dialog>
  );
}
