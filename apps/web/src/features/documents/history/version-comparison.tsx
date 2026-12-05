import type { EditorBlock } from '@dontskb/editor';
import { useMemo, useState } from 'react';
import { DocumentEditor } from '../../editor/document-editor';
import { compareDocumentVersions, type VersionComparisonSnapshot } from './version-diff';

const changeLabels = { added: '新增', removed: '移除', modified: '修改', moved: '移动' } as const;
const changeBadgeClasses = {
  added: 'bg-kb-success-tint text-kb-success',
  removed: 'bg-kb-danger-tint text-kb-danger',
  modified: 'bg-kb-warning-tint text-kb-accent-fg',
  moved: 'bg-kb-well text-kb-ink-2',
} as const;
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
  purpose,
}: {
  before: EditorBlock;
  after: EditorBlock;
  expanded: boolean;
  onToggle: (open: boolean) => void;
  purpose: 'restore' | 'recovery';
}) {
  return (
    <details
      className="mt-3 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-reading-surface-solid p-3"
      open={expanded}
      onToggle={event => onToggle(event.currentTarget.open)}
    >
      <summary className="min-h-8 cursor-pointer text-xs font-medium text-kb-accent-fg focus-visible:outline-2 focus-visible:outline-kb-amber">
        查看格式与结构变化
      </summary>
      {expanded ? (
        <>
          <p>{purpose === 'restore' ? '当前格式与结构' : '服务器格式与结构'}</p>
          <DocumentEditor
            content={{ type: 'doc', content: [before] }}
            onChange={() => undefined}
            editable={false}
            ariaLabel={purpose === 'restore' ? '当前块只读对比' : '服务器块只读对比'}
          />
          <p>{purpose === 'restore' ? '恢复后格式与结构' : '本机格式与结构'}</p>
          <DocumentEditor
            content={{ type: 'doc', content: [after] }}
            onChange={() => undefined}
            editable={false}
            ariaLabel={purpose === 'restore' ? '恢复后块只读对比' : '本机块只读对比'}
          />
        </>
      ) : null}
    </details>
  );
}

export function VersionComparison({
  current,
  target,
  purpose = 'restore',
}: {
  current: VersionComparisonSnapshot;
  target: VersionComparisonSnapshot;
  purpose?: 'restore' | 'recovery';
}) {
  const [expandedBlock, setExpandedBlock] = useState<number | null>(null);
  const comparison = useMemo(
    () => compareDocumentVersions(current, target),
    [current.title, current.content, target.title, target.content],
  );
  const unchanged = comparison.title === null && comparison.blocks.length === 0;
  return (
    <section
      className="version-comparison @container my-4 min-w-0 rounded-kb-panel border-[0.5px] border-kb-hairline bg-kb-well/55 p-4 text-xs leading-6 text-kb-ink [&_h3]:m-0 [&_h3]:mb-2 [&_h3]:text-sm [&_h3]:font-semibold [&_p]:my-2 [&_p]:whitespace-pre-wrap [&_p]:break-words"
      aria-label={purpose === 'restore' ? '恢复变更对比' : '本机草稿差异'}
    >
      <h3>{purpose === 'restore' ? '恢复后会发生什么' : '本机与服务器的差异'}</h3>
      <p className="version-comparison-note text-xs leading-6 text-kb-ink-2">
        {purpose === 'restore' ? '当前内容 → 所选版本。包含尚未保存的编辑；' : '服务器版本 → 本机草稿；'}
        按顶层块比较，嵌套列表和表格作为整体展示。
      </p>
      {unchanged ? <p>标题和正文与当前内容一致。</p> : null}
      {comparison.title === null ? null : (
        <div className="version-comparison-title my-3 grid gap-2 @min-[460px]:grid-cols-2 [&>strong]:col-span-full [&>strong]:font-medium [&>del]:rounded-kb-ribbon [&>del]:bg-kb-danger-tint [&>del]:px-3 [&>del]:py-2 [&>del]:text-kb-danger [&>ins]:rounded-kb-ribbon [&>ins]:bg-kb-success-tint [&>ins]:px-3 [&>ins]:py-2 [&>ins]:text-kb-success [&>ins]:no-underline">
          <strong>标题变更</strong>
          <del>{comparison.title.before || '无标题'}</del>
          <ins>{comparison.title.after || '无标题'}</ins>
        </div>
      )}
      {comparison.blocks.length === 0 ? null : (
        <>
          <p className="tabular-nums text-kb-ink-2">
            {comparison.blocks.filter(block => block.kind === 'added').length} 个新增 ·{' '}
            {comparison.blocks.filter(block => block.kind === 'removed').length} 个移除 ·{' '}
            {comparison.blocks.filter(block => block.kind === 'modified').length} 个修改 ·{' '}
            {comparison.blocks.filter(block => block.moved).length} 个移动
          </p>
          <ol className="version-comparison-blocks my-3 grid list-none gap-3 p-0 [&>li]:min-w-0 [&>li]:border-l-[3px] [&>li]:border-kb-amber [&>li]:pl-3 [&>li]:py-2 [&>li[data-change=added]]:border-kb-success [&>li[data-change=removed]]:border-kb-danger [&>li[data-change=moved]]:border-kb-ink-3 [&>li]:@min-[460px]:grid [&>li]:@min-[460px]:grid-cols-2 [&>li]:gap-x-3 [&>li>strong]:col-span-full [&>li>details]:col-span-full [&_strong]:font-medium">
            {comparison.blocks.map((block, index) => (
              <li key={index} data-change={block.kind}>
                <strong className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none ${changeBadgeClasses[block.kind]}`}
                  >
                    {changeLabels[block.kind]}
                    {block.moved && block.kind !== 'moved' ? '并移动' : ''}
                  </span>
                  <span className="tabular-nums text-kb-ink-2">
                    {block.beforePosition === undefined
                      ? ''
                      : `${purpose === 'restore' ? '当前' : '服务器'}第 ${block.beforePosition} 块`}
                    {block.beforePosition !== undefined && block.afterPosition !== undefined ? ' → ' : ''}
                    {block.afterPosition === undefined
                      ? ''
                      : `${purpose === 'restore' ? '恢复后' : '本机'}第 ${block.afterPosition} 块`}
                  </span>
                </strong>
                {block.before === undefined ? null : (
                  <div className="version-comparison-before col-start-1 mt-2 rounded-kb-ribbon bg-kb-danger-tint px-3 py-2 text-kb-ink [&>p]:line-through [&>small]:text-xs [&>small]:text-kb-danger">
                    <small>{purpose === 'restore' ? '当前' : '服务器版本'}</small>
                    <p>{blockText(block.before) || '空块'}</p>
                  </div>
                )}
                {block.after === undefined ? null : (
                  <div className="version-comparison-after col-start-2 mt-2 rounded-kb-ribbon bg-kb-success-tint px-3 py-2 text-kb-ink [&>small]:text-xs [&>small]:text-kb-success">
                    <small>{purpose === 'restore' ? '恢复后' : '本机草稿'}</small>
                    <p>{blockText(block.after) || '空块'}</p>
                  </div>
                )}
                {block.kind === 'modified' && block.before !== undefined && block.after !== undefined ? (
                  <BlockStructureComparison
                    purpose={purpose}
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
      <div className="version-comparison-assets min-w-0 border-t-[0.5px] border-kb-hairline pt-3 [&>strong]:font-medium [&>ul]:pl-5 [&_li]:break-words">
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
        <p className="version-comparison-note text-xs leading-6 text-kb-fg-muted">引用移除不会删除原始附件文件。</p>
      </div>
    </section>
  );
}
