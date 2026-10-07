import { AgentApproval } from '@dontskb/ui/agent-approval';
import { Button } from '../../ui/button';
import { AgentTextChanges, readAgentPreview } from './agent-preview';
import { agentStatusLabels } from './agent-turns';
import type { AgentProposal } from './agent-types';
export function AgentProposalCard({
  proposal: item,
  running,
  onPreview,
  onRefine,
  onOpenDocument,
  onOpenProposal,
}: {
  proposal: AgentProposal;
  running: boolean;
  onPreview: (item: AgentProposal) => void;
  onRefine?: ((item: AgentProposal) => void) | undefined;
  onOpenDocument?: ((id: string) => void) | undefined;
  onOpenProposal?: ((item: AgentProposal) => void) | undefined;
}) {
  const preview = readAgentPreview(item);
  return (
    <AgentApproval
      className="agent-proposal my-4"
      status={item.status === 'executing' ? 'verifying' : item.status}
      summary={item.summary}
      details={
        <>
          {preview ? (
            <div className="agent-proposal-target mt-2 text-xs text-muted">
              {preview.title}
              {preview.changedBlocks ? ` · ${preview.changedBlocks} 个内容块` : ''}
            </div>
          ) : null}
          <p className="my-2 text-xs text-muted">{agentStatusLabels[item.status]}</p>
          {preview?.before && preview.after ? (
            <details className="agent-compact-diff">
              <summary className="cursor-pointer py-2 text-xs">查看文字差异</summary>
              <AgentTextChanges
                compact
                before={preview.before}
                after={{ title: preview.title, content: preview.after }}
              />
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
            查看修改
          </Button>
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
