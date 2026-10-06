import { CheckCircleIcon, NotePencilIcon } from '@phosphor-icons/react';
import { Button } from '../../ui/button';
import { AgentCitation, type BlockCitation, parseBlockCitation } from './agent-citation';
import { AgentExecutionDetails } from './agent-execution-details';
import { AgentExecutionProgress } from './agent-execution-progress';
import { executionSteps } from './agent-execution-steps';
import { AgentTextChanges, readAgentPreview } from './agent-preview';
import { safeAgentUrl } from './agent-stream';
import { agentStatusLabels } from './agent-turns';
import type { AgentEvent, AgentProposal, AgentSnapshot } from './agent-types';

const toolLabels: Record<string, string> = {
  cite_document_block: '正在核对引用',
  read_document_relations: '正在查看文章关联',
  read_proposal: '正在阅读上一版提案',
  search_knowledge: '正在搜索知识库',
  read_attached_context: '读取附加上下文',
  read_document: '正在阅读文章',
  read_tree: '正在查看文章目录',
  prepare_change: '正在准备修改',
  prepare_page_operation: '正在准备页面操作',
  web_search: '正在搜索网页',
  web_extract: '正在阅读网页',
};
function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}
function sourcesFrom(steps: Record<string, unknown>[]) {
  const sources = new Map<string, { title: string; url: string; documentId: string; citation: BlockCitation | null }>();
  for (const step of steps) {
    if (!Array.isArray(step.sources)) continue;
    for (const value of step.sources) {
      const source = record(value);
      if (!source) continue;
      const url = typeof source.url === 'string' ? safeAgentUrl(source.url) : '';
      const documentId =
        typeof source.documentId === 'string' ? source.documentId : typeof source.id === 'string' ? source.id : '';
      if (!url && !documentId) continue;
      const citation = parseBlockCitation(source);
      sources.set(citation?.citationId ?? (url || documentId), {
        title: String(source.title ?? '参考来源'),
        url,
        documentId,
        citation,
      });
    }
  }
  return [...sources.values()];
}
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
  onRefine?: ((proposal: AgentProposal) => void) | undefined;
  onPreview: (proposal: AgentProposal) => void;
  onOpenDocument?: ((id: string, blockId?: string) => void) | undefined;
  onOpenProposal?: ((proposal: AgentProposal) => void) | undefined;
  onCancel: () => void;
  onResume: () => void;
}) {
  const steps = executionSteps(run, events);
  const current = [...steps]
    .reverse()
    .find(step => typeof step.name === 'string' && ['started', 'running'].includes(String(step.status)));
  const sources = sourcesFrom(steps);
  const label =
    run.status === 'running' ? (toolLabels[String(current?.name)] ?? '正在思考…') : agentStatusLabels[run.status];
  return (
    <section className="agent-turn-result" aria-label="本轮操作" data-status={run.status}>
      <AgentExecutionProgress run={run} events={events} />
      <div className="agent-run my-2 border-t border-subtle/60 pt-1 text-xs text-muted">
        <details>
          <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
            <span className="agent-run-status" aria-live={run.status === 'running' ? 'polite' : undefined}>
              <span className="agent-run-status-dot" aria-hidden="true" />
              {label}
            </span>
            <span className="agent-run-hint text-subtle"> · 查看过程</span>
          </summary>
          <AgentExecutionDetails run={run} events={events} onOpenDocument={onOpenDocument} />
        </details>
        {run.status === 'queued' ? (
          <Button variant="ghost" onClick={onCancel}>
            移除排队请求
          </Button>
        ) : run.status === 'interrupted' || run.status === 'failed' ? (
          <Button variant="ghost" disabled={busy} onClick={onResume}>
            继续运行
          </Button>
        ) : null}
      </div>
      {sources.length ? (
        <details className="agent-source-list my-2 text-xs text-muted">
          <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
            参考了 {sources.length} 个来源
          </summary>
          <div className="flex flex-wrap gap-1.5">
            {sources.map(source =>
              source.citation ? (
                <AgentCitation key={source.citation.citationId} source={source.citation} />
              ) : source.url ? (
                <a
                  className="inline-flex min-h-10 max-w-full items-center rounded-lg border border-subtle px-2.5 py-1.5 text-accent no-underline [overflow-wrap:anywhere] hover:bg-hover focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] pointer-coarse:min-h-11"
                  key={source.url}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  {source.title}
                </a>
              ) : (
                <Button variant="ghost" key={source.documentId} onClick={() => onOpenDocument?.(source.documentId)}>
                  {source.title}
                </Button>
              ),
            )}
          </div>
        </details>
      ) : null}
      {proposals.map(item => {
        const preview = readAgentPreview(item);
        return (
          <article
            className="agent-proposal my-4 overflow-hidden rounded-xl border border-subtle bg-raised"
            data-status={item.status}
            key={item.id}
          >
            <div className="agent-proposal-heading flex items-center gap-2 border-b border-subtle bg-panel/60 px-3.5 py-2.5 text-xs font-medium text-muted">
              {item.status === 'applied' ? (
                <CheckCircleIcon size={16} weight="fill" className="text-accent" />
              ) : (
                <NotePencilIcon size={16} />
              )}
              <span>
                {item.status === 'applied' ? '已应用修改' : item.status === 'pending' ? '待你确认' : '建议修改'}
              </span>
            </div>
            <div className="px-3.5 py-3">
              <strong className="block text-sm leading-relaxed font-medium text-foreground">{item.summary}</strong>
              {preview ? (
                <div className="agent-proposal-target mt-2 text-xs text-muted">
                  {preview.title}
                  {preview.changedBlocks ? ` · ${preview.changedBlocks} 个内容块` : ''}
                </div>
              ) : null}
              <p className="my-2 text-xs leading-relaxed text-muted">{agentStatusLabels[item.status]}</p>
              {preview?.before && preview.after ? (
                <details className="agent-compact-diff">
                  <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
                    查看文字差异
                  </summary>
                  <AgentTextChanges
                    compact
                    before={preview.before}
                    after={{ title: preview.title, content: preview.after }}
                  />
                </details>
              ) : null}
              <div className="agent-row mt-3 flex flex-wrap items-center gap-1">
                {onRefine &&
                  (!item.action || item.action === 'content') &&
                  ['pending', 'rejected'].includes(item.status) && (
                    <Button variant="ghost" disabled={run.status === 'running'} onClick={() => onRefine(item)}>
                      继续调整
                    </Button>
                  )}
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
              </div>
            </div>
          </article>
        );
      })}
    </section>
  );
}
