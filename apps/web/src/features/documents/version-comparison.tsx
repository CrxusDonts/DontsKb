import { useMemo, useState } from 'react';
import type { EditorBlock } from '@dontskb/editor';
import { compareDocumentVersions, type VersionComparisonSnapshot } from './version-diff';
import './version-comparison.css';
import { DocumentEditor } from '../editor/document-editor';

const changeLabels = { added: '新增', removed: '移除', modified: '修改', moved: '移动' } as const;
function blockText(node: EditorBlock): string {
  const labels: Record<string, string> = {
    paragraph: '空段落',
    heading: '空标题',
    horizontalRule: '分隔线',
    assetImage: '图片',
    attachment: '附件',
    diagram: '图表',
  };
  return (
    node.text ??
    node.content?.map(blockText).join('') ??
    String(node.attrs?.filename ?? node.attrs?.code ?? labels[node.type] ?? '内容块')
  );
}

function BlockStructureComparison({
  before,
  after,
  expanded,
  onToggle,
}: {
  before: EditorBlock;
  after: EditorBlock;
  expanded: boolean;
  onToggle: (open: boolean) => void;
}) {
  return (
    <details open={expanded} onToggle={event => onToggle(event.currentTarget.open)}>
      <summary>查看格式与结构变化</summary>
      {expanded ? (
        <>
          <p>当前格式与结构</p>
          <DocumentEditor
            content={{ type: 'doc', content: [before] }}
            onChange={() => undefined}
            editable={false}
            ariaLabel="当前块只读对比"
          />
          <p>恢复后格式与结构</p>
          <DocumentEditor
            content={{ type: 'doc', content: [after] }}
            onChange={() => undefined}
            editable={false}
            ariaLabel="恢复后块只读对比"
          />
        </>
      ) : null}
    </details>
  );
}

export function VersionComparison({
  current,
  target,
}: {
  current: VersionComparisonSnapshot;
  target: VersionComparisonSnapshot;
}) {
  const [expandedBlock, setExpandedBlock] = useState<number | null>(null);
  const comparison = useMemo(
    () => compareDocumentVersions(current, target),
    [current.title, current.content, target.title, target.content],
  );
  const unchanged = comparison.title === null && comparison.blocks.length === 0;
  return (
    <section className="version-comparison" aria-label="恢复变更对比">
      <h3>恢复后会发生什么</h3>
      <p className="version-comparison-note">
        当前内容 → 所选版本。包含尚未保存的编辑；按顶层块比较，嵌套列表和表格作为整体展示。
      </p>
      {unchanged ? <p>标题和正文与当前内容一致。</p> : null}
      {comparison.title === null ? null : (
        <div className="version-comparison-title">
          <strong>标题变更</strong>
          <del>{comparison.title.before || '无标题'}</del>
          <ins>{comparison.title.after || '无标题'}</ins>
        </div>
      )}
      {comparison.blocks.length === 0 ? null : (
        <>
          <p>
            {comparison.blocks.filter(block => block.kind === 'added').length} 个新增 ·{' '}
            {comparison.blocks.filter(block => block.kind === 'removed').length} 个移除 ·{' '}
            {comparison.blocks.filter(block => block.kind === 'modified').length} 个修改 ·{' '}
            {comparison.blocks.filter(block => block.moved).length} 个移动
          </p>
          <ol className="version-comparison-blocks">
            {comparison.blocks.map((block, index) => (
              <li key={index} data-change={block.kind}>
                <strong>
                  {changeLabels[block.kind]}
                  {block.moved && block.kind !== 'moved' ? '并移动' : ''} ·{' '}
                  {block.beforePosition === undefined ? '' : `当前第 ${block.beforePosition} 块`}
                  {block.beforePosition !== undefined && block.afterPosition !== undefined ? ' → ' : ''}
                  {block.afterPosition === undefined ? '' : `恢复后第 ${block.afterPosition} 块`}
                </strong>
                {block.before === undefined ? null : (
                  <div className="version-comparison-before">
                    <small>当前</small>
                    <p>{blockText(block.before) || '空块'}</p>
                  </div>
                )}
                {block.after === undefined ? null : (
                  <div className="version-comparison-after">
                    <small>恢复后</small>
                    <p>{blockText(block.after) || '空块'}</p>
                  </div>
                )}
                {block.kind === 'modified' && block.before !== undefined && block.after !== undefined ? (
                  <BlockStructureComparison
                    before={block.before}
                    after={block.after}
                    expanded={expandedBlock === index}
                    onToggle={open =>
                      setExpandedBlock(previous => (open ? index : previous === index ? null : previous))
                    }
                  />
                ) : null}
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="version-comparison-assets">
        <strong>附件引用</strong>
        {comparison.assets.added.length + comparison.assets.removed.length === 0 ? (
          <p>没有变化。</p>
        ) : (
          <ul>
            {comparison.assets.added.map((asset, index) => (
              <li key={`add-${index}`}>新增引用：{asset.label}</li>
            ))}
            {comparison.assets.removed.map((asset, index) => (
              <li key={`remove-${index}`}>移除引用：{asset.label}</li>
            ))}
          </ul>
        )}
        <p className="version-comparison-note">引用移除不会删除原始附件文件。</p>
      </div>
    </section>
  );
}
