import { Button } from '../../ui/button';
import { executionSteps } from './agent-execution-steps';
import { AgentProposalCard } from './agent-proposal-card';
import { AgentRunActivity } from './agent-run-activity';
import { AgentExecutionDetails, runErrors } from './agent-execution-details';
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
  includeActivity = true,
  blocked = false,
  canResume = true,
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
  includeActivity?: boolean;
  blocked?: boolean;
  canResume?: boolean;
}) {
  return (
    <section className="agent-turn-result w-full min-w-0" aria-label="本轮操作" data-status={run.status}>
      {includeActivity ? <AgentRunActivity run={run} events={events} onOpenDocument={onOpenDocument} /> : null}
      {run.status === 'queued' ? (
        <Button variant="ghost" onClick={onCancel}>
          移除排队请求
        </Button>
      ) : canResume &&
        (run.status === 'interrupted' || run.status === 'failed' || run.status === 'cancelled' || blocked) ? (
        <div className="agent-run-recovery my-3 rounded-lg bg-panel px-3 py-2 text-xs">
          <p className="m-0 mb-2" role="alert">
            {runErrors[run.errorCode ?? ''] ??
              (blocked
                ? '任务还有未完成的要求，可以继续处理。'
                : run.status === 'cancelled'
                  ? '运行已停止，已保留本轮进展。'
                  : run.status === 'interrupted'
                    ? '运行已中断，已保留本轮进展。'
                    : '这次请求未能完成，已保留本轮进展。')}
          </p>
          <Button variant="secondary" disabled={busy} onClick={onResume}>
            继续运行
          </Button>
        </div>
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
      {!includeActivity ? (
        <details className="agent-model-diagnostics my-2 text-xs text-muted">
          <summary className="cursor-pointer py-2">运行诊断</summary>
          <AgentExecutionDetails run={run} events={events} onOpenDocument={onOpenDocument} modelsOnly />
        </details>
      ) : null}
    </section>
  );
}
