import { AgentCitation, parseBlockCitation, type BlockCitation } from './agent-citation';
import { Sparkle } from '@phosphor-icons/react';
import { AgentExecutionDetails } from './agent-execution-details';
import { AgentTextChanges, readAgentPreview } from './agent-preview';
import { safeAgentUrl } from './agent-stream';
import type { AgentEvent, AgentProposal, AgentSnapshot } from './agent-types';
import { agentStatusLabels } from './agent-turns';

const toolLabels: Record<string, string> = {
 cite_document_block: '正在核对引用', read_document_relations: '正在查看文章关联', read_proposal: '正在阅读上一版提案',
 search_knowledge: '正在搜索知识库', read_attached_context: '读取附加上下文', read_document: '正在阅读文章', read_tree: '正在查看文章目录',
 prepare_change: '正在准备修改', prepare_page_operation: '正在准备页面操作',
 web_search: '正在搜索网页', web_extract: '正在阅读网页',
};
function record(value: unknown): Record<string, unknown> | null {
 return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}
function sourcesFrom(steps: Record<string, unknown>[]) {
 const sources = new Map<string, { title: string; url: string; documentId: string; citation: BlockCitation | null }>();
 for (const step of steps) {
  if (!Array.isArray(step.sources)) continue;
  for (const value of step.sources) {
   const source = record(value); if (!source) continue;
   const url = typeof source.url === 'string' ? safeAgentUrl(source.url) : '';
   const documentId = typeof source.documentId === 'string' ? source.documentId : typeof source.id === 'string' ? source.id : '';
   if (!url && !documentId) continue;
   const citation=parseBlockCitation(source);
   sources.set(citation?.citationId ?? (url || documentId), { title: String(source.title ?? '参考来源'), url, documentId, citation });
  }
 }
 return [...sources.values()];
}
export function AgentTurnResult({ run, proposals, events, busy, onPreview, onRefine, onOpenDocument, onCancel, onResume }: {
 run: AgentSnapshot['runs'][number]; proposals: AgentProposal[]; events: AgentEvent[]; busy: boolean;
 onRefine?: ((proposal: AgentProposal) => void) | undefined;
 onPreview: (proposal: AgentProposal) => void; onOpenDocument?: ((id: string) => void) | undefined;
 onCancel: () => void; onResume: () => void;
}) {
 const steps: Record<string, unknown>[] = run.timeline?.length ? run.timeline : events.filter(event => event.runId === run.id && event.type === 'tool_status').map(event => event.payload);
 const latestTool = [...steps].reverse().find(step => typeof step.name === 'string');
 const current = latestTool && ['started', 'running'].includes(String(latestTool.status)) ? latestTool : null;
 const sources = sourcesFrom(steps);
 const label = run.status === 'running' ? toolLabels[String(current?.name)] ?? '正在思考…' : agentStatusLabels[run.status];
 return <section className="agent-turn-result" aria-label="本轮操作">
  <div className="agent-run"><details><summary><span aria-live={run.status === 'running' ? 'polite' : undefined}>{label}</span><span className="agent-run-hint"> · 查看过程</span></summary><AgentExecutionDetails run={run} events={events} onOpenDocument={onOpenDocument} /></details>
   {run.status === 'queued' ? <button onClick={onCancel}>移除排队请求</button> : run.status === 'interrupted' || run.status === 'failed' ? <button disabled={busy} onClick={onResume}>继续运行</button> : null}
  </div>
  {sources.length ? <details className="agent-source-list"><summary>参考了 {sources.length} 个来源</summary><div>{sources.map(source => source.citation ? <AgentCitation key={source.citation.citationId} source={source.citation} /> : source.url ? <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{source.title}</a> : <button key={source.documentId} onClick={() => onOpenDocument?.(source.documentId)}>{source.title}</button>)}</div></details> : null}
  {proposals.map(item => {
   const preview = readAgentPreview(item);
   return <article className="agent-proposal" data-status={item.status} key={item.id}>
    <div className="agent-proposal-heading"><Sparkle size={16} /><span>{item.status === 'applied' ? '已应用修改' : '建议修改'}</span></div>
    <strong>{item.summary}</strong>
    {preview ? <div className="agent-proposal-target">{preview.title}{preview.changedBlocks ? ` · ${preview.changedBlocks} 个内容块` : ''}</div> : null}
    <p>{agentStatusLabels[item.status]}</p>
    {preview?.before && preview.after ? <details className="agent-compact-diff"><summary>查看文字差异</summary><AgentTextChanges compact before={preview.before} after={{ title: preview.title, content: preview.after }} /></details> : null}
    <div className="agent-row">{onRefine && (!item.action || item.action === 'content') && ['pending','rejected'].includes(item.status) && <button disabled={run.status === 'running'} onClick={()=>onRefine(item)}>继续调整</button>}<button className={item.status === 'pending' ? 'agent-primary' : ''} onClick={() => onPreview(item)}>查看修改</button>{item.status === 'applied' ? <button onClick={() => onOpenDocument?.(item.documentId)}>查看文章</button> : null}</div>
   </article>;
  })}
 </section>;
}
