const labels: Record<string, string> = {
 toolCallCount: '发起工具调用数', stopReason: '结束原因', totalBlocks: '内容块总数', baseProposalId: '基础提案 ID', requestParseStatus: '请求解析状态', query: '查询', documentId: '文章 ID', contextId: '上下文 ID', proposalId: '提案 ID', blockId: '内容块 ID',
 title: '标题', view: '读取格式', revision: '版本', baseRevision: '基础版本', limit: '数量上限', offset: '起始位置',
 maxCharacters: '字符上限', action: '操作', status: '状态', summary: '摘要', totalCharacters: '完整内容字符数',
 url: '地址', blockCount: '内容块数', blockIds: '内容块', continuation: '继续读取', operationCount: '修改操作数',
 itemCount: '本次返回数量', hasMore: '还有后续内容', messageCount: '输入消息数', toolCount: '可用工具数', maxOutputTokens: '输出 Token 上限',
};
export function AgentStepSummary({ title, value }: { title: string; value: unknown }) {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
 const summary = value as Record<string, unknown>;
 const fields = Object.entries(summary).filter(([key, value]) => labels[key] && (['string', 'number', 'boolean'].includes(typeof value) || (Array.isArray(value) && value.every(item => typeof item === 'string'))));
 const items = Array.isArray(summary.items) ? summary.items : [];
 return <section className="my-3 rounded-lg bg-panel p-3"><h5 className="m-0 mb-2 text-xs font-medium text-foreground">{title}</h5>
  <dl className="m-0 space-y-1">{fields.map(([key, value]) => <div key={key}><dt className="inline">{labels[key]}：</dt><dd className="m-0 inline">{typeof value === 'boolean' ? value ? '是' : '否' : Array.isArray(value) ? value.join('、') : String(value)}</dd></div>)}</dl>
  {typeof summary.excerpt === 'string' && summary.excerpt ? <p className="my-2 max-h-48 overflow-auto whitespace-pre-wrap">{summary.excerpt}</p> : null}
  {items.length ? <ul className="my-2 pl-4">{items.map((item, index) => { const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}; return <li key={index}>{String(row.title ?? row.summary ?? row.documentId ?? row.url ?? row.blockId ?? row.action ?? '结果项')}{typeof row.excerpt === 'string' ? <p className="my-1 whitespace-pre-wrap">{row.excerpt}</p> : null}</li>; })}</ul> : null}
  {summary.truncated || summary.itemsTruncated ? <p className="mb-0 text-subtle">这里只展示部分摘要。</p> : null}
  {!fields.length && !items.length && !summary.excerpt ? <p className="m-0">此步骤未提供可展示的摘要。</p> : null}
 </section>;
}
