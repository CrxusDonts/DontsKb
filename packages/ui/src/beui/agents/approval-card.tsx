// Adapted from BeUI ApprovalCard MIT registry. Controlled document decision surface;
// question/radio/demo workflow omitted. Business gates and receipts belong to consumers.
import { ChatTextIcon, CheckIcon, CircleNotchIcon, XIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { cn } from '../utils';
export type ApprovalStatus = 'pending' | 'verifying' | 'applied' | 'rejected' | 'conflict' | 'expired';
const labels: Record<ApprovalStatus, string> = {
  pending: '待你确认',
  verifying: '结果待核实',
  applied: '已应用修改',
  rejected: '已拒绝',
  conflict: '存在冲突',
  expired: '已过期',
};
export function ApprovalCard({
  status,
  summary,
  details,
  actions,
  className,
  showHeader = true,
}: {
  status: ApprovalStatus;
  summary: ReactNode;
  details?: ReactNode;
  actions?: ReactNode;
  className?: string | undefined;
  showHeader?: boolean;
}) {
  const Icon =
    status === 'verifying'
      ? CircleNotchIcon
      : status === 'applied'
        ? CheckIcon
        : status === 'rejected'
          ? XIcon
          : ChatTextIcon;
  return (
    <article
      data-slot="approval-card"
      data-status={status}
      className={cn('w-full min-w-0 overflow-hidden rounded-xl border border-subtle bg-panel p-3 text-sm', className)}
    >
      <div className="flex items-start gap-2.5">
        {showHeader ? <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" /> : null}
        <div className="min-w-0 flex-1">
          {showHeader ? (
            <div className="mb-2 flex min-w-0 flex-wrap items-start gap-2">
              <strong className="min-w-0 flex-1 font-medium leading-6 [overflow-wrap:anywhere]">{summary}</strong>
              <span className="rounded-md border border-subtle px-2 py-1 text-xs text-muted">{labels[status]}</span>
            </div>
          ) : null}
          {details}
          <div className={cn('flex flex-wrap items-center gap-2', showHeader && 'mt-3')}>{actions}</div>
        </div>
      </div>
    </article>
  );
}
