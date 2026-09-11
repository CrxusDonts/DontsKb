const labels: Record<string, string> = {
  toolCallCount: '发起工具调用数',
  stopReason: '结束原因',
  totalBlocks: '内容块总数',
  query: '查询',
  documentId: '文章 ID',
  contextId: '上下文 ID',
  proposalId: '提案 ID',
  blockId: '内容块 ID',
  title: '标题',
  view: '读取格式',
  revision: '版本',
  baseRevision: '基础版本',
  limit: '数量上限',
  offset: '起始位置',
  maxCharacters: '字符上限',
  action: '操作',
  status: '状态',
  summary: '摘要',
  totalCharacters: '完整内容字符数',
  markdownCharacters: 'Markdown 字符数',
  url: '地址',
  blockCount: '内容块数',
  blockIds: '内容块',
  continuation: '继续读取',
  itemCount: '本次返回数量',
  hasMore: '还有后续内容',
  messageCount: '输入消息数',
  toolCount: '可用工具数',
  maxOutputTokens: '输出 Token 上限',
};
const editTypes: Record<string, string> = {
  insert: '插入',
  replace: '替换内容块',
  replace_text: '替换文字',
  delete: '删除',
  move: '移动',
  set_attributes: '修改属性',
  set_image: '替换图片',
  set_diagram: '替换图表',
};
const anchors: [string, string][] = [
  ['afterBlockId', '之后'],
  ['beforeBlockId', '之前'],
  ['parentBlockId', '内'],
];
function row(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
/** Bounded projections only: the write body itself never reaches this record. */
function describeEdit(value: unknown): string {
  const edit = row(value);
  const parts: string[] = [editTypes[String(edit.type)] ?? String(edit.type ?? '修改')];
  const anchor = anchors.find(([key]) => typeof edit[key] === 'string');
  if (anchor) parts.push(` 到 ${String(edit[anchor[0]])} ${anchor[1]}${edit.at === 'start' ? '开头' : ''}`);
  else if (edit.at === 'start') parts.push(' 到开头');
  else if (edit.at === 'end') parts.push(' 到末尾');
  else if (typeof edit.blockId === 'string') parts.push(` ${edit.blockId}`);
  if (Array.isArray(edit.blockIds)) parts.push(` ${String(edit.blockIds.length)} 个内容块`);
  const fragment: string[] = [];
  if (typeof edit.markdownCharacters === 'number') fragment.push(`Markdown ${String(edit.markdownCharacters)} 字符`);
  if (typeof edit.blocks === 'number') fragment.push(`结构块 ${String(edit.blocks)} 个`);
  if (typeof edit.find === 'string') fragment.push(`查找 “${edit.find}”`);
  if (edit.replaceAll === true) fragment.push('全部匹配');
  if (fragment.length) parts.push(` · ${fragment.join(' · ')}`);
  return parts.join('');
}
export function AgentStepSummary({ title, value }: { title: string; value: unknown }) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const summary = value as Record<string, unknown>;
  const fields = Object.entries(summary).filter(
    ([key, value]) =>
      labels[key] &&
      (['string', 'number', 'boolean'].includes(typeof value) ||
        (Array.isArray(value) && value.every(item => typeof item === 'string'))),
  );
  const items = Array.isArray(summary.items) ? summary.items : [];
  const edits = Array.isArray(summary.edits) ? summary.edits : [];
  return (
    <section className="my-3 rounded-lg bg-panel p-3">
      <h5 className="m-0 mb-2 text-xs font-medium text-foreground">{title}</h5>
      <dl className="m-0 space-y-1">
        {fields.map(([key, value]) => (
          <div key={key}>
            <dt className="inline">{labels[key]}：</dt>
            <dd className="m-0 inline">
              {typeof value === 'boolean'
                ? value
                  ? '是'
                  : '否'
                : Array.isArray(value)
                  ? value.join('、')
                  : String(value)}
            </dd>
          </div>
        ))}
      </dl>
      {edits.length ? (
        <>
          <p className="my-2 mb-1">
            共 {String(typeof summary.editCount === 'number' ? summary.editCount : edits.length)} 处修改
            {summary.editsTruncated ? '，这里只展示前 8 处' : ''}
          </p>
          <ol className="my-2 pl-4">
            {edits.map((edit, index) => (
              <li key={index}>{describeEdit(edit)}</li>
            ))}
          </ol>
        </>
      ) : null}
      {typeof summary.excerpt === 'string' && summary.excerpt ? (
        <p className="my-2 max-h-48 overflow-auto whitespace-pre-wrap">{summary.excerpt}</p>
      ) : null}
      {items.length ? (
        <ul className="my-2 pl-4">
          {items.map((item, index) => {
            const entry = row(item);
            return (
              <li key={index}>
                {String(
                  entry.title ??
                    entry.summary ??
                    entry.documentId ??
                    entry.url ??
                    entry.blockId ??
                    entry.action ??
                    '结果项',
                )}
                {typeof entry.excerpt === 'string' ? <p className="my-1 whitespace-pre-wrap">{entry.excerpt}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {summary.truncated || summary.itemsTruncated ? <p className="mb-0 text-subtle">这里只展示部分摘要。</p> : null}
      {!fields.length && !items.length && !edits.length && !summary.excerpt ? (
        <p className="m-0">此步骤未提供可展示的摘要。</p>
      ) : null}
    </section>
  );
}
