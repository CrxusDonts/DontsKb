import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { ArrowRight, FileText, Globe, Inbox, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import { Badge } from '../cuelark/badge';
import { Confirmation } from '../cuelark/confirmation';
import { AgentInternalLink } from '../navigation';

type Detail = BackendComponents['schemas']['AgentProposalDetail'];
type Proposal = Detail['proposal'];
type SystemActionDetail = BackendComponents['schemas']['AgentSystemActionDetail'];

const STATUS_LABELS: Record<Proposal['status'], string> = {
  pending: '待确认',
  applied: '已应用',
  rejected: '已拒绝',
  expired: '已过期',
  conflicted: '冲突',
  executing: '执行中',
  unknown: '结果未知',
  cancelled: '已拒绝',
};

const STATUS_TONES: Record<Proposal['status'], string> = {
  pending: 'bg-kb-warning-tint text-kb-warning',
  applied: 'bg-kb-success-tint text-kb-success',
  rejected: 'bg-kb-well text-kb-ink-2',
  expired: 'bg-kb-well text-kb-ink-2',
  conflicted: 'bg-kb-warning-tint text-kb-warning',
  executing: 'bg-kb-accent-soft text-kb-accent-fg',
  unknown: 'bg-kb-danger-tint text-kb-danger',
  cancelled: 'bg-kb-well text-kb-ink-2',
};

const DOMAIN_META: Record<SystemActionDetail['domain'], { label: string; Icon: typeof Inbox }> = {
  capture: { label: '收集箱', Icon: Inbox },
  document: { label: '文章管理', Icon: FileText },
  blog: { label: '博客与分享', Icon: Globe },
  workspace: { label: '工作区', Icon: SlidersHorizontal },
};

const RISK_META: Record<SystemActionDetail['riskLevel'], { label: string; tone: string }> = {
  low: { label: '低风险', tone: 'bg-kb-success-tint text-kb-success' },
  medium: { label: '中风险', tone: 'bg-kb-warning-tint text-kb-warning' },
  high: { label: '高风险', tone: 'bg-kb-danger-tint text-kb-danger' },
};

function resolveConfirmLabel(systemAction: SystemActionDetail | null | undefined): string {
  if (systemAction?.domain === 'blog' && systemAction.action === 'publish') return '确认发布';
  if (systemAction?.domain === 'blog' && systemAction.action === 'share_create') return '确认创建分享';
  return '确认执行';
}

function resolveTargetHref(
  targetRef: BackendComponents['schemas']['AgentWorkRef'] | null | undefined,
  receiptTargetId?: string | null,
  domain?: SystemActionDetail['domain'],
  action?: string,
): { href: string; defaultLabel: string } | null {
  if (targetRef?.refType === 'document') {
    return { href: `/documents/${encodeURIComponent(targetRef.documentId)}`, defaultLabel: '打开文章' };
  }
  if (targetRef?.refType === 'capture') {
    return { href: `/captures/${encodeURIComponent(targetRef.captureId)}`, defaultLabel: '打开收集条目' };
  }
  if (receiptTargetId) {
    if (domain === 'document' || domain === 'blog' || action === 'promote') {
      return { href: `/documents/${encodeURIComponent(receiptTargetId)}`, defaultLabel: '打开文章' };
    }
    if (domain === 'capture') {
      return { href: `/captures/${encodeURIComponent(receiptTargetId)}`, defaultLabel: '打开收集条目' };
    }
  }
  return null;
}

export function SystemActionCard({
  proposal,
  detail,
  status,
  busy,
  onConfirm,
  onReject,
  onVerify,
}: {
  proposal: Proposal;
  detail: Detail | null;
  status: Proposal['status'];
  busy: boolean;
  onConfirm: () => void;
  onReject: () => void;
  onVerify: () => void;
}) {
  const systemAction = detail?.systemAction ?? null;
  const domainMeta = systemAction ? DOMAIN_META[systemAction.domain] : null;
  const riskMeta = systemAction ? RISK_META[systemAction.riskLevel] : null;
  const isHighRisk = Boolean(systemAction?.riskLevel === 'high' || systemAction?.requiresExplicitApproval);
  const title = systemAction?.title?.trim() || proposal.summary;
  const descriptionParts = [domainMeta?.label, systemAction?.targetLabel?.trim() || undefined].filter(Boolean);
  const description = descriptionParts.length > 0 ? descriptionParts.join(' · ') : undefined;
  const targetLink = resolveTargetHref(
    systemAction?.targetRef,
    proposal.receipt?.targetId,
    systemAction?.domain,
    systemAction?.action,
  );
  const changes = systemAction?.changes ?? [];
  const summaryText = systemAction?.summary?.trim() || (detail?.beforeMarkdown?.trim() ?? '');

  return (
    <Confirmation
      title={title}
      description={description}
      risk={isHighRisk ? 'high' : 'low'}
      data-slot="system-action-card"
      data-domain={systemAction?.domain}
      data-action={systemAction?.action}
      indicator={
        <div className="flex flex-wrap items-center gap-2">
          {riskMeta && (
            <span
              data-slot="system-action-risk-badge"
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${riskMeta.tone}`}
            >
              {riskMeta.label}
            </span>
          )}
          <span
            role="status"
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${STATUS_TONES[status]}`}
          >
            {STATUS_LABELS[status]}
          </span>
          {proposal.autoApproved ? (
            <Badge variant="warning" size="sm">
              Bypass
            </Badge>
          ) : null}
        </div>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed">
        {systemAction?.requiresExplicitApproval && status === 'pending' && (
          <div
            data-slot="system-action-explicit-approval"
            role="note"
            className="flex items-start gap-2 rounded-[12px] border border-kb-danger/25 bg-kb-danger-tint/70 px-3 py-2 text-xs text-kb-danger"
          >
            <ShieldAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>对外公开操作，即使在免审批（Bypass）模式下也必须由你手动确认。</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-kb-ink-2">
          {domainMeta && (
            <>
              <span className="inline-flex items-center gap-1">
                <domainMeta.Icon aria-hidden className="size-3" />
                {domainMeta.label}
              </span>
              <span aria-hidden>·</span>
            </>
          )}
          <span>
            有效期至 {new Date(proposal.expiresAt).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })}
          </span>
        </div>

        {status === 'conflicted' && (
          <p role="alert" className="m-0 text-xs text-kb-warning">
            目标资源已被修改，原提案未应用。
          </p>
        )}
        {status === 'executing' && (
          <p role="status" className="m-0 flex items-center gap-2 text-xs text-kb-fg-muted">
            <Spinner />
            操作正在执行或核实，等待正式回执。
          </p>
        )}
        {status === 'unknown' && (
          <p className="m-0 text-xs text-kb-danger">结果未知，原操作已保留。请核实结果后再继续。</p>
        )}
        {proposal.receipt && <p className="m-0 text-xs text-kb-success">系统操作已执行</p>}

        {detail ? (
          <div className="space-y-2.5">
            {summaryText && summaryText !== title && (
              <p className="m-0 whitespace-pre-wrap break-words text-[13px] text-kb-ink-2">{summaryText}</p>
            )}
            {targetLink && (
              <div>
                <AgentInternalLink
                  href={targetLink.href}
                  className="inline-flex items-center gap-1 text-xs font-medium text-kb-amber underline underline-offset-2"
                >
                  {systemAction?.targetLabel
                    ? `${targetLink.defaultLabel}《${systemAction.targetLabel}》`
                    : targetLink.defaultLabel}
                </AgentInternalLink>
              </div>
            )}
            {changes.length > 0 && (
              <div
                data-slot="system-action-changes"
                className="overflow-hidden rounded-[12px] border-[0.5px] border-kb-hairline bg-kb-well/50"
              >
                <table aria-label="变更明细" className="w-full table-fixed text-left text-xs">
                  <tbody>
                    {changes.map((change, index) => (
                      <tr
                        key={`${change.label}-${index}`}
                        className="border-b-[0.5px] border-kb-hairline last:border-0"
                      >
                        <th
                          scope="row"
                          className="w-1/3 break-words bg-kb-well/65 px-3 py-2 align-top font-medium text-kb-ink-2"
                        >
                          {change.label}
                        </th>
                        <td className="min-w-0 break-words px-3 py-2 text-kb-ink">
                          {change.before != null &&
                          change.before !== '' &&
                          change.after != null &&
                          change.after !== '' ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span className="text-kb-ink-3 line-through">{change.before}</span>
                              <ArrowRight aria-hidden className="size-3 shrink-0 text-kb-ink-3" />
                              <span className="font-medium text-kb-ink">{change.after}</span>
                            </span>
                          ) : change.after != null && change.after !== '' ? (
                            <span className="font-medium text-kb-ink">{change.after}</span>
                          ) : change.before != null && change.before !== '' ? (
                            <span className="text-kb-ink-3 line-through">{change.before}</span>
                          ) : (
                            <span className="text-kb-ink-3">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div role="status" aria-label="正在读取完整提案" className="space-y-2 py-1">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-4/5" />
            <span className="sr-only">正在读取完整提案…</span>
          </div>
        )}

        {(status === 'pending' || status === 'unknown') && (
          <footer className="flex flex-wrap gap-1.5 [&_button]:pointer-coarse:min-h-11">
            {status === 'pending' && detail && (
              <>
                <Button variant="primary" size="sm" disabled={busy} onClick={onConfirm}>
                  {resolveConfirmLabel(systemAction)}
                </Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={onReject}>
                  拒绝
                </Button>
              </>
            )}
            {status === 'unknown' && (
              <Button size="sm" disabled={busy} onClick={onVerify}>
                核实结果
              </Button>
            )}
          </footer>
        )}
      </div>
    </Confirmation>
  );
}
