import type { BackendComponents } from '@dontskb/api-client';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Link } from '@tanstack/react-router';
import { Ellipsis } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Badge } from '../cuelark/badge';
import { Confirmation } from '../cuelark/confirmation';
import { ArtifactReports } from './artifact-reports';
import { NativeProposalContent, parseNativeProposal } from './native-proposal-content';
import { buildProposalArticleDiff } from './proposal-diff';
import { DiffStatPills, ProposalDiffView } from './proposal-diff-view';

type Detail = BackendComponents['schemas']['AgentProposalDetail'];
type Proposal = Detail['proposal'];
const labels = {
  pending: '待确认',
  applied: '已应用',
  rejected: '已拒绝',
  expired: '已过期',
  conflicted: '冲突',
  executing: '执行中',
  unknown: '结果未知',
  cancelled: '已拒绝',
};
const tones = {
  pending: 'bg-kb-warning-tint text-kb-warning',
  applied: 'bg-kb-success-tint text-kb-success',
  rejected: 'bg-kb-subtle text-kb-fg-muted',
  expired: 'bg-kb-subtle text-kb-fg-muted',
  conflicted: 'bg-kb-warning-tint text-kb-warning',
  executing: 'bg-kb-tint text-kb-tint-fg',
  unknown: 'bg-kb-danger-tint text-kb-danger',
  cancelled: 'bg-kb-subtle text-kb-fg-muted',
};
function parseParameters(text: string) {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* Preserve the original projection when it is not a JSON object. */
  }
  return undefined;
}

function serviceActionLabel(detail: Detail): string {
  if (detail.mcpAction) {
    return `${detail.mcpAction.connectionName} / ${detail.mcpAction.tool}`;
  }
  return detail.beforeTitle;
}

function serviceActionTitle(detail: Detail) {
  const baseLabel = serviceActionLabel(detail);
  const args = detail.mcpAction?.arguments ?? parseParameters(detail.afterMarkdown);
  if (!args) return baseLabel;
  const tool = detail.mcpAction?.tool ?? detail.beforeTitle.split(' / ').at(-1);
  const repository =
    typeof args.owner === 'string' && typeof args.repo === 'string'
      ? `${args.owner}/${args.repo}`
      : typeof args.repository === 'string'
        ? args.repository
        : null;
  if (!repository) return baseLabel;
  const issue = typeof args.issue_number === 'number' ? ` #${args.issue_number}` : '';
  if (tool === 'create_issue' || (tool === 'issue_write' && args.method === 'create'))
    return `在 ${repository} 创建 Issue`;
  if (tool === 'update_issue' || (tool === 'issue_write' && args.method === 'update'))
    return `在 ${repository} 更新 Issue${issue}`;
  if (tool === 'add_issue_comment') return `在 ${repository} 为 Issue${issue} 添加评论`;
  return `${baseLabel} · ${repository}`;
}

function Parameters({ text, structured }: { text: string; structured?: Record<string, unknown> | undefined }) {
  const values = structured ?? parseParameters(text);
  if (!values) return <pre className="whitespace-pre-wrap break-words text-xs">{text}</pre>;
  return (
    <table aria-label="全部参数" className="w-full table-fixed bg-kb-paper text-left text-xs">
      <tbody>
        {Object.entries(values).map(([key, value]) => {
          const content = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
          return (
            <tr key={key} className="border-b border-kb-line last:border-0">
              <th
                scope="row"
                className="w-1/3 break-words bg-kb-sidebar/70 px-3 py-2 align-top font-mono text-[11px] font-medium text-kb-fg-muted"
              >
                {key}
              </th>
              <td className="min-w-0 px-3 py-2 text-kb-fg">
                {content.length > 160 ? (
                  <details className="kb-disclosure group/parameter">
                    <summary className="list-none cursor-pointer break-words pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                      <span className="line-clamp-2 group-open/parameter:hidden">{content.slice(0, 120)}…</span>
                      <span className="group-open/parameter:hidden">展开</span>
                      <span className="hidden group-open/parameter:inline">收起</span>
                    </summary>
                    <pre className="whitespace-pre-wrap break-words">{content}</pre>
                  </details>
                ) : (
                  <pre className="m-0 whitespace-pre-wrap break-words font-kb-ui">{content}</pre>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
export function ProposalCard({
  proposal,
  detail,
  status,
  busy,
  onConfirm,
  onReject,
  onAdjust,
  onVerify,
}: {
  proposal: Proposal;
  detail: Detail | null;
  status: Proposal['status'];
  busy: boolean;
  onConfirm: () => void;
  onReject: () => void;
  onAdjust?: (() => void) | undefined;
  onVerify: () => void;
}) {
  const [artifactReady, setArtifactReady] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [compare, setCompare] = useState(false);
  const [parameters, setParameters] = useState(false);
  const compareTrigger = useRef<HTMLButtonElement>(null);
  const parametersTrigger = useRef<HTMLButtonElement>(null);
  const adjustFocusTransfer = useRef(false);
  const parameterPanel = useRef<HTMLDivElement>(null);
  const beforeNative = useMemo(() => parseNativeProposal(detail?.beforeContent), [detail?.beforeContent]);
  const afterNative = useMemo(() => parseNativeProposal(detail?.afterContent), [detail?.afterContent]);
  const nativeInvalid = beforeNative.status === 'invalid' || afterNative.status === 'invalid';
  const create = proposal.kind === 'document_create';
  const document = proposal.kind === 'document_edit' || create;
  const service = proposal.kind === 'mcp_action';
  const diffStats = useMemo(
    () => (document ? buildProposalArticleDiff(detail, create) : null),
    [detail, document, create],
  );
  const risk = detail?.mcpAction?.risk ?? detail?.beforeMarkdown.match(/^风险：[ \t]*(\w+)[ \t]*$/m)?.[1];
  const serviceBaseLabel = detail ? serviceActionLabel(detail) : undefined;
  const riskLabel =
    risk === 'low' || risk === 'read' ? '低风险' : risk === 'content' ? '中风险' : risk === 'high' ? '高风险' : null;
  const riskTone =
    risk === 'low' || risk === 'read'
      ? 'bg-kb-success-tint text-kb-success'
      : risk === 'content'
        ? 'bg-kb-warning-tint text-kb-warning'
        : 'bg-kb-danger-tint text-kb-danger';
  const title = !detail
    ? proposal.summary
    : document
      ? create
        ? `新建《${detail.afterTitle}》`
        : `修改《${detail.beforeTitle}》`
      : service
        ? serviceActionTitle(detail)
        : detail.afterTitle || proposal.summary;
  return (
    <>
      <Confirmation
        title={title}
        description={service && serviceBaseLabel && title !== serviceBaseLabel ? serviceBaseLabel : undefined}
        risk={service && risk === 'high' ? 'high' : 'low'}
        indicator={
          <div className="flex flex-wrap items-center gap-2">
            {' '}
            {document && <DiffStatPills stats={diffStats} />}
            {service && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${riskLabel ? riskTone : 'bg-kb-subtle text-kb-fg-muted'}`}
              >
                {riskLabel ?? '风险未提供'}
              </span>
            )}
            <span
              role="status"
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${tones[status]}`}
            >
              {labels[status]}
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
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-kb-fg-faint">
            {document && !create && (
              <>
                <span>基于第 {proposal.baseRevision} 版</span>
                <span aria-hidden>·</span>
              </>
            )}
            <span>
              有效期至{' '}
              {new Date(proposal.expiresAt).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </div>
          {status === 'conflicted' && (
            <p role="alert" className="text-kb-warning">
              页面已被修改，原提案未应用。请核对全文对比。
            </p>
          )}
          {status === 'executing' && (
            <p role="status" className="flex items-center gap-2 text-kb-fg-muted">
              <Spinner />
              操作正在执行或核实，等待正式回执。
            </p>
          )}
          {status === 'unknown' && (
            <p className="text-kb-danger">
              {service ? '服务可能已经执行。请到目标服务查看记录，再刷新这里的状态。' : '结果未知，原操作已保留。'}
            </p>
          )}
          {proposal.receipt && (
            <p className="text-xs text-kb-success">
              {proposal.receipt.action === 'mcp_action'
                ? '服务已返回成功回执'
                : proposal.receipt.action === 'capture_note'
                  ? '收集条目已创建'
                  : proposal.receipt.action === 'document_create'
                    ? '已创建新页面'
                    : `已写入第 ${proposal.receipt.revision} 版`}
            </p>
          )}
          {proposal.receipt?.externalResult && (
            <div className="space-y-1 text-xs">
              {proposal.receipt.externalResult.text?.map((text, index) => (
                <pre key={index} className="max-h-48 overflow-auto whitespace-pre-wrap break-words">
                  {text}
                </pre>
              ))}
              {proposal.receipt.externalResult.resources?.map((r, index) => {
                let link: URL;
                try {
                  link = new URL(r.uri ?? '');
                } catch {
                  return null;
                }
                return link.protocol === 'https:' && !link.password && !link.username ? (
                  <a key={index} className="block underline" href={link.href} target="_blank" rel="noopener noreferrer">
                    {r.title || r.name || link.hostname}
                  </a>
                ) : null;
              })}
              {proposal.receipt.externalResult.structuredContent != null && (
                <details className="kb-disclosure">
                  <summary>结构化结果</summary>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(proposal.receipt.externalResult.structuredContent, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          )}
          {(proposal.receipt?.action === 'document_edit' || proposal.receipt?.action === 'document_create') && (
            <Link
              className="text-xs text-kb-primary underline"
              to="/documents/$documentId"
              params={{ documentId: proposal.receipt.targetId }}
            >
              打开文章
            </Link>
          )}
          {proposal.receipt?.action === 'capture_note' && (
            <Link
              className="text-xs text-kb-primary underline"
              to="/captures/$captureId"
              params={{ captureId: proposal.receipt.targetId }}
            >
              打开收集条目
            </Link>
          )}
          {detail ? (
            document ? (
              <ProposalDiffView
                before={create ? '（新页面）' : `# ${detail.beforeTitle}\n\n${detail.beforeMarkdown}`}
                after={`# ${detail.afterTitle}\n\n${detail.afterMarkdown}`}
              />
            ) : service ? (
              <>
                <p className="whitespace-pre-wrap text-xs text-kb-fg-muted">
                  {detail.beforeMarkdown.replace(/^风险：[ \t]*\w+[ \t]*\n?/m, '').trim()}
                </p>
                <div
                  ref={parameterPanel}
                  tabIndex={-1}
                  className="outline-none focus-visible:ring-2 focus-visible:ring-kb-primary"
                >
                  <details
                    open
                    className="kb-disclosure group/params overflow-hidden rounded-kb-control bg-kb-subtle/60"
                  >
                    <summary className="cursor-pointer select-none px-3 py-1.5 text-xs font-medium text-kb-fg-muted hover:text-kb-fg group-open/params:border-b group-open/params:border-kb-line/60">
                      调用参数
                    </summary>
                    <Parameters text={detail.afterMarkdown} structured={detail.mcpAction?.arguments} />
                  </details>
                </div>
              </>
            ) : (
              <div>
                <p aria-label="收集正文" className="m-0 line-clamp-3 whitespace-pre-wrap break-words">
                  {detail.afterMarkdown}
                </p>
                <details
                  open={captureOpen}
                  onToggle={event => setCaptureOpen(event.currentTarget.open)}
                  className="mt-2 text-xs text-kb-fg-muted"
                >
                  <summary className="cursor-pointer py-1 pointer-coarse:min-h-11">查看完整正文</summary>
                  {captureOpen && (
                    <pre
                      aria-label="完整收集正文"
                      className="whitespace-pre-wrap break-words font-kb-ui text-sm leading-relaxed"
                    >
                      {detail.afterMarkdown}
                    </pre>
                  )}
                </details>
              </div>
            )
          ) : (
            <div role="status" aria-label="正在读取完整提案" className="space-y-2 py-1">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-4/5" />
              <span className="sr-only">正在读取完整提案…</span>
            </div>
          )}
          {document && afterNative.status === 'valid' && (
            <div className="max-h-80 min-w-0 overflow-y-auto rounded-kb-control bg-kb-paper/60 p-1 shadow-kb-card">
              <NativeProposalContent content={afterNative.document} label="候选正文预览" />
            </div>
          )}
          {detail?.artifacts && (
            <ArtifactReports
              reports={detail.artifacts}
              previewInBody={afterNative.status === 'valid'}
              onAvailabilityChange={setArtifactReady}
            />
          )}
          {document && nativeInvalid && (
            <p role="alert" className="text-xs text-kb-danger">
              完整正文无法显示，请重新生成提案后再确认。原始内容与格式属性已保留。
            </p>
          )}
          {!!detail?.warnings.length && (
            <p role="alert" className="text-xs text-kb-warning">
              交换文本预览存在格式限制：{detail.warnings.map(item => item.desc).join('；')}。请同时核对完整正文。
            </p>
          )}
          {(status === 'pending' || status === 'unknown' || status === 'conflicted') && (
            <footer className="flex flex-wrap gap-1.5 [&_button]:pointer-coarse:min-h-11">
              {status === 'pending' && detail && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy || (document && nativeInvalid) || (!!detail?.artifacts?.length && !artifactReady)}
                  onClick={onConfirm}
                >
                  {document ? '应用到页面' : service ? '确认执行' : '保存到收集箱'}
                </Button>
              )}
              {document && (status === 'pending' || status === 'conflicted') && (
                <Button
                  ref={compareTrigger}
                  variant="secondary"
                  size="sm"
                  disabled={!detail}
                  onClick={() => setCompare(true)}
                >
                  查看全文对比
                </Button>
              )}
              {service && status === 'pending' && (
                <Button
                  ref={parametersTrigger}
                  variant="secondary"
                  size="sm"
                  disabled={!detail}
                  onClick={() => {
                    setParameters(true);
                    parameterPanel.current?.focus();
                  }}
                >
                  查看参数
                </Button>
              )}
              {document && status === 'pending' && onAdjust && (
                <Button
                  className="@max-[420px]/proposal:hidden"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={onAdjust}
                >
                  调整要求
                </Button>
              )}
              {status === 'pending' && detail && (
                <Button
                  className={document || service ? '@max-[420px]/proposal:hidden' : undefined}
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={onReject}
                >
                  拒绝
                </Button>
              )}
              {(document || service) && status === 'pending' && detail && (
                <DropdownMenu>
                  <TooltipProvider>
                    <Tooltip content="更多提案操作">
                      <DropdownMenuTrigger asChild>
                        <IconButton
                          className="hidden @max-[420px]/proposal:inline-flex"
                          size="sm"
                          label="更多提案操作"
                          icon={<Ellipsis aria-hidden />}
                          disabled={busy}
                        />
                      </DropdownMenuTrigger>
                    </Tooltip>
                  </TooltipProvider>
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={event => {
                      if (adjustFocusTransfer.current) {
                        event.preventDefault();
                        adjustFocusTransfer.current = false;
                        // The menu's modal focus trap must be gone before the
                        // composer consumes the adjustment and focuses its input.
                        onAdjust?.();
                      }
                    }}
                  >
                    {document && onAdjust && (
                      <DropdownMenuItem
                        disabled={busy}
                        onSelect={() => {
                          adjustFocusTransfer.current = true;
                        }}
                      >
                        调整要求
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem disabled={busy} onSelect={onReject}>
                      拒绝
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {status === 'unknown' && (
                <Button size="sm" disabled={busy} onClick={onVerify}>
                  {service ? '刷新状态' : '核实结果'}
                </Button>
              )}
            </footer>
          )}
        </div>
      </Confirmation>
      <Dialog open={compare} onOpenChange={setCompare}>
        <DialogContent
          size="xl"
          aria-describedby={undefined}
          onCloseAutoFocus={event => {
            event.preventDefault();
            compareTrigger.current?.focus({ preventScroll: true });
          }}
        >
          <DialogTitle>全文对比</DialogTitle>
          {detail && (
            <>
              <div className="grid min-w-0 gap-4 md:grid-cols-2">
                {(
                  [
                    ['修改前', create ? '' : detail.beforeTitle, create ? '（新页面）' : detail.beforeMarkdown],
                    ['修改后', detail.afterTitle, detail.afterMarkdown],
                  ] as const
                ).map(([label, title, body]) => {
                  const native = label === '修改后' ? afterNative : beforeNative;
                  return (
                    <section
                      key={label}
                      aria-label={label}
                      className="min-w-0 rounded-kb-card bg-kb-paper p-3.5 shadow-kb-card"
                    >
                      <h4 className="mb-2 font-semibold">
                        {label} · {title}
                      </h4>
                      {native.status === 'valid' ? (
                        <NativeProposalContent content={native.document} label={label + '原生正文'} />
                      ) : (
                        <pre className="whitespace-pre-wrap break-words font-kb-ui text-sm leading-7">{body}</pre>
                      )}
                    </section>
                  );
                })}
              </div>
              <details className="kb-disclosure text-xs text-kb-fg-muted">
                <summary className="cursor-pointer py-2">完整正文与格式属性</summary>
                <div className="grid gap-4 md:grid-cols-2">
                  <pre className="overflow-x-auto">{JSON.stringify(detail.beforeContent, null, 2)}</pre>
                  <pre className="overflow-x-auto">{JSON.stringify(detail.afterContent, null, 2)}</pre>
                </div>
              </details>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={parameters} onOpenChange={setParameters}>
        <DialogContent
          size="lg"
          aria-describedby={undefined}
          onCloseAutoFocus={event => {
            event.preventDefault();
            parametersTrigger.current?.focus({ preventScroll: true });
          }}
        >
          <DialogTitle>全部参数</DialogTitle>
          {detail && <Parameters text={detail.afterMarkdown} structured={detail.mcpAction?.arguments} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
