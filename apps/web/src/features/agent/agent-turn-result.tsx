import { Button } from '../../ui/button';
import { executionSteps } from './agent-execution-steps';
import { AgentProposalCard } from './agent-proposal-card';
import { AgentRunActivity } from './agent-run-activity';
import { sourcesFrom } from './agent-source-view';
import { AgentSources } from './agent-sources';
import type { AgentEvent, AgentProposal, AgentSnapshot } from './agent-types';
export function AgentTurnResult({
  run,
  proposals,
  events,
  busy,
  onPreview,
  onRefine,
  onOpenDocument,
  onOpenProposal,
  onCancel,
  onResume,
}: {
  run: AgentSnapshot['runs'][number];
  proposals: AgentProposal[];
  events: AgentEvent[];
  busy: boolean;
  onRefine?: ((item: AgentProposal) => void) | undefined;
  onPreview: (item: AgentProposal) => void;
  onOpenDocument?: ((id: string, blockId?: string) => void) | undefined;
  onOpenProposal?: ((item: AgentProposal) => void) | undefined;
  onCancel: () => void;
  onResume: () => void;
}) {
  return (
    <section className="agent-turn-result" aria-label="本轮操作" data-status={run.status}>
      <AgentRunActivity run={run} events={events} onOpenDocument={onOpenDocument} />
      {run.status === 'queued' ? (
        <Button variant="ghost" onClick={onCancel}>
          移除排队请求
        </Button>
      ) : run.status === 'interrupted' || run.status === 'failed' ? (
        <Button variant="ghost" disabled={busy} onClick={onResume}>
          继续运行
        </Button>
      ) : null}
      <AgentSources sources={sourcesFrom(executionSteps(run, events))} onOpenDocument={onOpenDocument} />
      {proposals.map(item => (
        <AgentProposalCard
          key={item.id}
          proposal={item}
          running={run.status === 'running'}
          onPreview={onPreview}
          onRefine={onRefine}
          onOpenDocument={onOpenDocument}
          onOpenProposal={onOpenProposal}
        />
      ))}
    </section>
  );
}
