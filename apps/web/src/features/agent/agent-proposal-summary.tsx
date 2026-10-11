import type { EditorBlock } from '@dontskb/editor';
import { compareDocumentVersions, serializeVersionBlock } from '../documents/version-diff';
import { readAgentPreview } from './agent-preview';
import type { AgentProposal } from './agent-types';

function media(node: EditorBlock | undefined): EditorBlock[] {
  if (!node) return [];
  if (
    ['assetImage', 'diagram', 'attachment', 'htmlEmbed'].includes(node.type) ||
    (node.type === 'codeBlock' && String(node.attrs?.language).toLowerCase() === 'mermaid')
  )
    return [node];
  return node.content?.flatMap(media) ?? [];
}
export function AgentProposalSummary({ proposal }: { proposal: AgentProposal }) {
  const preview = readAgentPreview(proposal);
  if (!preview) return null;
  const diff =
    preview.before && preview.after
      ? compareDocumentVersions(preview.before, { title: preview.title, content: preview.after })
      : null;
  const mediaChanges = diff?.blocks.filter(
    block => serializeVersionBlock(media(block.before)) !== serializeVersionBlock(media(block.after)),
  ).length;
  const consequences = {
    content: '确认后会将整份修改应用到这篇文章，并保留修改前的历史版本。',
    create: '确认后会新建文章，原有文章保持不变。',
    move: '确认后会移动文章及其子页面，正文保持不变。',
    trash: '确认后会将文章及其子页面移入回收站，可以恢复。',
    restore: '确认后会恢复文章及同批移入的子页面。',
  };
  return (
    <section className="agent-proposal-summary" aria-label="确认后的变化">
      <div className="agent-proposal-summary-heading">
        <h3>本次变化</h3>
        {proposal.baseRevision != null ? <span>基础版本 {proposal.baseRevision}</span> : null}
      </div>
      <div className="agent-proposal-summary-changes">
        {diff ? (
          <>
            <p>{diff.title ? `标题：${diff.title.before} → ${diff.title.after}` : '标题保持不变'}</p>
            <p>
              {diff.blocks.length
                ? `正文变化：影响 ${preview.changedBlocks ?? diff.blocks.length} 个内容块`
                : '正文保持不变'}
            </p>
            <p>
              {mediaChanges ? `媒体变化：${mediaChanges} 处图片、图表、附件或 HTML 内容 / 属性调整` : '媒体保持不变'}
            </p>
          </>
        ) : (
          <p>{preview.action === 'create' ? '新文章内容可在最终效果中审阅。' : '文章位置或状态变化可在下方审阅。'}</p>
        )}
      </div>
      <p className="agent-proposal-consequence">{consequences[preview.action]}</p>
      <details className="agent-technical-details">
        <summary>技术详情</summary>
        <p>提案 ID：{proposal.id}</p>
        <p>文章 ID：{proposal.documentId}</p>
        <p>基础版本：{proposal.baseRevision}</p>
        <pre>{JSON.stringify({ preview: proposal.preview, receipt: proposal.receipt }, null, 2)}</pre>
      </details>
    </section>
  );
}
