import type { BackendComponents } from '@dontskb/api-client';
import { AgentApproval } from '@dontskb/ui/agent-approval';
import { Button } from '@dontskb/ui/button';
import { Dialog } from '@dontskb/ui/dialog';
import { Textarea } from '@dontskb/ui/textarea';
import { FileTextIcon, ShieldCheckIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { getPlatform } from '../../platform/runtime';
import { useAccountId } from '../auth/account-scope';
import { DraftStore } from '../documents/draft-store';
import { type ApprovalDecision, decisionRecord } from './approval-decision';
import { definitelyRejected } from './operation-outcome';
import type { PersonalAgentApi } from './personal-agent-api';
import { ProposalDiffView } from './proposal-diff-view';
import { publishAgentWrite } from './write-recovery';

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
  sourceCount,
}: {
  presentation?: 'dialog' | 'inline' | 'responsive';
  sourceCount?: number | undefined;
  proposal: Proposal;
  api: PersonalAgentApi;
  scope: string;
  close: () => void;
  refresh: () => void;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
}) {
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
  useEffect(() => {
    if (inline) panel.current?.focus({ preventScroll: true });
  }, [inline]);
  const label =
    proposal.kind === 'mcp_action'
      ? '服务操作提案'
      : proposal.kind === 'capture_note'
        ? '收集条目提案'
        : '文章修改提案';
  const adjustId = useId();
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
  const adjustKey = key + ':adjust';
  const [adjustIntent, setAdjustIntent] = useState<{
    operationId: string;
    instruction: string;
    baseRevision: number;
  } | null>(() => {
    try {
      const value = localStorage.getItem(adjustKey);
      return value ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  });
  const [adjusting, setAdjusting] = useState(!!adjustIntent);
  const [instruction, setInstruction] = useState(adjustIntent?.instruction ?? '');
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
    if (current.kind === 'document_edit' && owner && pending?.action === 'confirm' && value.status !== 'pending')
      publishAgentWrite(origin, owner, value.targetId, {
        operationId: value.id,
        status: value.status === 'applied' ? 'applied' : 'finished',
      });
    if (value.status !== 'pending') {
      localStorage.removeItem(key);
      setPending(null);
    }
    if (value.status !== 'pending') refresh();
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
      if (current.kind === 'document_edit' && action === 'confirm' && owner && result.status !== 'pending')
        publishAgentWrite(origin, owner, result.targetId, {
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
  async function adjust() {
    setBusy(true);
    setError(null);
    try {
      const intent = adjustIntent ?? {
        operationId: crypto.randomUUID(),
        instruction,
        baseRevision: current.goalRevision,
      };
      localStorage.setItem(adjustKey, JSON.stringify(intent));
      setAdjustIntent(intent);
      await api.steer(current.taskId, intent.operationId, intent.baseRevision, intent.instruction);
      localStorage.removeItem(adjustKey);
      setAdjustIntent(null);
      refresh();
      close();
    } catch (e) {
      if (definitelyRejected(e)) {
        localStorage.removeItem(adjustKey);
        setAdjustIntent(null);
      }
      setError('调整尚未确认。原提案不会被改写；请核实原操作或重新同步任务。');
    } finally {
      setBusy(false);
    }
  }
  const status = pending
    ? 'verifying'
    : current.status === 'executing' || current.status === 'unknown'
      ? 'verifying'
      : current.status === 'conflicted'
        ? 'conflict'
        : current.status === 'cancelled'
          ? 'rejected'
          : current.status;
  const content = (
    <>
      <div className="personal-approval-header mb-3 flex items-start justify-between gap-3">
        <div className="personal-approval-title">
          <span className="personal-proposal-glyph">
            {current.status === 'applied' ? <ShieldCheckIcon aria-hidden /> : <FileTextIcon aria-hidden />}
          </span>
          <div>
            <h2 className="text-lg font-semibold">
              {current.kind === 'mcp_action'
                ? '检查服务操作'
                : current.kind === 'capture_note'
                  ? current.summary
                  : current.summary}
            </h2>
            <p>{current.status === 'applied' ? '正式结果已核实' : '先检查影响与差异，再决定是否执行'}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" aria-label="关闭提案" onClick={close}>
          <XIcon aria-hidden />
        </Button>
      </div>
      <div className="personal-approval-body min-h-0 flex-1 overflow-y-auto">
        <AgentApproval
          status={status}
          showHeader={current.kind === 'mcp_action'}
          className={current.kind === 'mcp_action' ? undefined : 'personal-approval-notice'}
          summary={current.summary}
          details={
            <>
              <p>
                {current.kind === 'mcp_action'
                  ? '将对外部服务执行以下完整参数。请核对连接、风险、资源和基准版本；写入后按原操作核实。'
                  : current.kind === 'capture_note'
                    ? '仅创建一张未发布文字卡片，不修改已有卡片。'
                    : `仅在确认后保存。基于文章修订 ${current.baseRevision}`}{' '}
                · 目标版本 {current.goalRevision}
              </p>
              <p className="text-xs text-muted">有效期至 {new Date(current.expiresAt).toLocaleString()}</p>
              {current.kind === 'mcp_action' ? (
                <p className="text-xs text-muted">
                  每次外部执行最多预留60秒；核实结果会授权一次独立、最多60秒的只读查询，不重置原任务用量。每项操作最多20次派发。
                </p>
              ) : null}
              {current.status === 'executing' ? <p role="status">服务操作正在执行或核实，尚无成功回执。</p> : null}
              {current.status === 'unknown' ? (
                <p role="status">结果未知，保留原操作，只查询回执，不再次提交写入。</p>
              ) : null}
              {current.status === 'cancelled' ? <p>提案已撤销，不会继续写入。</p> : null}
              {current.status === 'conflicted' ? (
                <p role="alert">文章已经更新。本提案未应用；请读取新版本后重新发起修改。</p>
              ) : null}
              {current.receipt ? (
                <p role="status">
                  权威回执：
                  {current.receipt.action === 'mcp_action'
                    ? `外部服务已核实操作，结果修订 ${current.receipt.revision}`
                    : current.receipt.action === 'capture_note'
                      ? `已创建收集条目 ${current.receipt.targetId}`
                      : `已保存修订 ${current.receipt.revision}`}
                  。
                </p>
              ) : null}
            </>
          }
        />
        {detail ? (
          <>
            <div className="personal-proposal-facts personal-preview-facts">
              <span>
                修改范围
                <strong>
                  {current.kind === 'document_edit'
                    ? `${detail.changedBlockIds.length} 个正文块${detail.beforeTitle !== detail.afterTitle ? ' · 标题更新' : ''}`
                    : current.kind === 'capture_note'
                      ? '新建未发布文字条目'
                      : '批准的完整参数'}
                </strong>
              </span>
              <span>
                引用来源<strong>{sourceCount === undefined ? '见任务材料' : `${sourceCount} 份已读材料`}</strong>
              </span>
              <span>
                正式写入<strong>{current.receipt ? '回执已核实' : '确认后执行一次'}</strong>
              </span>
            </div>
            {current.kind === 'document_edit' ? (
              <ProposalDiffView
                before={`# ${detail.beforeTitle}\n\n${detail.beforeMarkdown}`}
                after={`# ${detail.afterTitle}\n\n${detail.afterMarkdown}`}
              />
            ) : null}
            {current.kind === 'document_edit' ? (
              <details className="personal-full-preview">
                <summary>完整修改前后文</summary>
                <div className="personal-approval-columns">
                  <section aria-label="修改前">
                    <h3 className="font-medium">修改前 · {detail.beforeTitle}</h3>
                    <pre className="whitespace-pre-wrap break-words font-ui text-sm leading-7">
                      {detail.beforeMarkdown}
                    </pre>
                  </section>
                  <section aria-label="修改后">
                    <h3 className="font-medium">修改后 · {detail.afterTitle}</h3>
                    <pre className="whitespace-pre-wrap break-words font-ui text-sm leading-7">
                      {detail.afterMarkdown}
                    </pre>
                  </section>
                </div>
              </details>
            ) : (
              <>
                <div className="personal-approval-columns">
                  <section aria-label="修改前">
                    <h3 className="font-medium">修改前 · {detail.beforeTitle}</h3>
                    <pre className="whitespace-pre-wrap break-words font-ui text-sm leading-7">
                      {detail.beforeMarkdown}
                    </pre>
                  </section>
                  <section aria-label="修改后">
                    <h3 className="font-medium">修改后 · {detail.afterTitle}</h3>
                    <pre className="whitespace-pre-wrap break-words font-ui text-sm leading-7">
                      {detail.afterMarkdown}
                    </pre>
                  </section>
                </div>
              </>
            )}
            {detail.warnings.length ? (
              <div role="alert" className="text-sm text-muted">
                交换文本预览存在格式限制：{detail.warnings.map(item => item.desc).join('；')}。请同时核对完整正文。
              </div>
            ) : null}
            <details className="mb-4 text-xs text-muted">
              <summary className="min-h-11 cursor-pointer content-center">完整正文与格式属性</summary>
              <div className="grid gap-4 md:grid-cols-2">
                <pre className="overflow-x-auto">{JSON.stringify(detail.beforeContent, null, 2)}</pre>
                <pre className="overflow-x-auto">{JSON.stringify(detail.afterContent, null, 2)}</pre>
              </div>
            </details>
          </>
        ) : (
          <p>正在读取完整提案…</p>
        )}
        {adjusting ? (
          <section className="my-3">
            <label htmlFor={adjustId}>调整任务要求</label>
            <Textarea
              id={adjustId}
              value={instruction}
              readOnly={!!adjustIntent || busy}
              maxLength={12000}
              onChange={e => setInstruction(e.target.value)}
            />
            <p className="text-xs text-muted">
              更新目标版本并撤销未应用的旧提案，保留已发生的结果与用量。新提案仍需检查确认。
            </p>
            <Button disabled={busy || !instruction.trim()} onClick={() => void adjust()}>
              {adjustIntent ? '核实上次调整' : '确认调整要求'}
            </Button>
          </section>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm leading-7">
            {error}
          </p>
        ) : null}
      </div>
      <footer className="flex shrink-0 flex-wrap gap-2 border-t border-subtle pt-3">
        {current.kind === 'mcp_action' && current.status === 'unknown' ? (
          <Button disabled={busy} onClick={() => void reconcile()}>
            按原操作核实服务结果
          </Button>
        ) : null}
        {current.status === 'pending' && detail ? (
          pending ? (
            <Button disabled={busy} onClick={() => void decide(pending.action)}>
              按原操作重试
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                disabled={busy || !!adjustIntent || Date.parse(current.expiresAt) <= Date.now()}
                onClick={() => void decide('confirm')}
              >
                {current.kind === 'mcp_action'
                  ? '确认服务操作'
                  : current.kind === 'capture_note'
                    ? '确认收集'
                    : '确认修改'}
              </Button>
              <Button disabled={busy || !!adjustIntent} onClick={() => setAdjusting(true)}>
                调整要求
              </Button>
              <Button disabled={busy || !!adjustIntent} onClick={() => void decide('reject')}>
                拒绝提案
              </Button>
            </>
          )
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="personal-approval-reload"
          disabled={busy}
          onClick={() => void reload()}
        >
          {pending ? '核实执行结果' : '重新读取'}
        </Button>
      </footer>
    </>
  );
  return inline ? (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={label}
      role="region"
      data-state={current.status}
      className="personal-approval-panel personal-approval-inline"
    >
      {content}
    </section>
  ) : (
    <Dialog
      open
      aria-label={label}
      onOpenChange={open => {
        if (!open) close();
      }}
      className="personal-approval-panel personal-agent-screen m-0 flex h-dvh max-h-dvh w-screen max-w-none min-w-0 flex-col rounded-none sm:m-auto sm:h-auto sm:max-h-[90dvh] sm:max-w-5xl sm:rounded-xl"
    >
      {content}
    </Dialog>
  );
}
