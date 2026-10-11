import { AgentApproval } from '@dontskb/ui/agent-approval';
import { Button } from '../../ui/button';
import { compareDocumentVersions } from '../documents/version-diff';
import { AgentTextChanges, readAgentPreview } from './agent-preview';
import type { AgentProposal } from './agent-types';
export function AgentProposalCard({
  proposal: item,
  running,
  onPreview,
  onRefine,
  onOpenDocument,
  onOpenProposal,
  onReject,
}: {
  proposal: AgentProposal;
  running: boolean;
  onPreview: (item: AgentProposal) => void;
  onRefine?: ((item: AgentProposal) => void) | undefined;
  onOpenDocument?: ((id: string) => void) | undefined;
  onOpenProposal?: ((item: AgentProposal) => void) | undefined;
  onReject?: ((item: AgentProposal) => void) | undefined;
}) {
  const preview = readAgentPreview(item);
  const diff =
    preview?.before && preview.after
      ? compareDocumentVersions(preview.before, { title: preview.title, content: preview.after })
      : null;
  const bounded = !!diff && diff.blocks.length <= 3 && JSON.stringify(diff).length <= 6000;
  return (
    <AgentApproval
      className="agent-proposal my-4 bg-raised p-3.5"
      status={item.status === 'executing' ? 'verifying' : item.status}
      summary={item.summary}
      details={
        <>
          {preview ? (
            <div className="agent-proposal-target mt-2 text-xs text-muted">
              <span className="agent-proposal-target-label">修改目标</span>
              <strong>{preview.title}</strong>
              {preview.changedBlocks ? ` · ${preview.changedBlocks} 个内容块` : ''}
            </div>
          ) : null}
          {preview?.before && preview.after ? (
            <details className="agent-compact-diff" open={bounded || undefined}>
              <summary className="cursor-pointer py-2 text-xs">查看文字差异</summary>
              {bounded ? (
                <AgentTextChanges
                  compact
                  before={preview.before}
                  after={{ title: preview.title, content: preview.after }}
                />
              ) : (
                <p className="text-xs text-muted">修改较多，请打开完整预览核对。</p>
              )}
            </details>
          ) : null}
        </>
      }
      actions={
        <>
          {onRefine && (!item.action || item.action === 'content') && ['pending', 'rejected'].includes(item.status) ? (
            <Button variant="ghost" disabled={running} onClick={() => onRefine(item)}>
              继续调整
            </Button>
          ) : null}
          <Button variant={item.status === 'pending' ? 'primary' : 'ghost'} onClick={() => onPreview(item)}>
            {item.status === 'pending' ? '查看修改' : '查看修改记录'}
          </Button>
          {item.status === 'pending' && onReject ? (
            <Button variant="ghost" size="sm" disabled={running} onClick={() => onReject(item)}>
              拒绝建议
            </Button>
          ) : null}
          {item.status === 'applied' ? (
            <Button
              variant="ghost"
              onClick={() => (onOpenProposal ? onOpenProposal(item) : onOpenDocument?.(item.documentId))}
            >
              查看文章
            </Button>
          ) : null}
        </>
      }
    />
  );
}
