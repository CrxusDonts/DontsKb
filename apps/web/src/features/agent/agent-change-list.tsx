import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { useMemo, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { useProtectedImage } from '../assets/asset-content';
import { compareDocumentVersions } from '../documents/version-diff';
import { ZoomableImage } from '../media/image-viewer';
import { inlineChanges } from './agent-inline-diff';

function nodeText(node: EditorBlock): string {
  if (node.text !== undefined) return node.text;
  return node.content?.map(nodeText).join(node.type === 'paragraph' || node.type === 'heading' ? '' : '\n') ?? '';
}
function TextComparison({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => inlineChanges(before, after), [before, after]);
  return (
    <div className="agent-diff-sides">
      <section className="agent-diff-before" aria-label="基线原文">
        <h5>基线原文</h5>
        <div className="agent-inline-diff">
          {parts
            .filter(part => part.kind !== 'added')
            .map((part, index) =>
              part.kind === 'removed' ? (
                <del key={index} aria-label={`删除：${part.text}`}>
                  {part.text}
                </del>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          {!before ? <p className="agent-diff-empty">此位置没有原文</p> : null}
        </div>
      </section>
      <section className="agent-diff-after" aria-label="修改建议">
        <h5>修改建议</h5>
        <div className="agent-inline-diff">
          {parts
            .filter(part => part.kind !== 'removed')
            .map((part, index) =>
              part.kind === 'added' ? (
                <ins key={index} aria-label={`新增：${part.text}`}>
                  {part.text}
                </ins>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          {!after ? <p className="agent-diff-empty">建议移除此内容</p> : null}
        </div>
      </section>
    </div>
  );
}
function mediaNodes(node: EditorBlock | undefined): EditorBlock[] {
  return !node
    ? []
    : ['assetImage', 'diagram', 'attachment'].includes(node.type)
      ? [node]
      : (node.content?.flatMap(mediaNodes) ?? []);
}
function MediaThumbnail({ node }: { node: EditorBlock }) {
  const id = String(node.attrs?.[node.type === 'diagram' ? 'previewAssetId' : 'assetId'] ?? '');
  const image = useProtectedImage(id);
  return (
    <figure className="agent-media-thumbnail">
      {image.url ? (
        <ZoomableImage
          src={image.url}
          alt={String(node.attrs?.filename ?? '图表预览')}
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
          onError={() => image.onError(image.version)}
        />
      ) : (
        <p role={image.error ? 'alert' : 'status'}>{image.error ?? '正在加载缩略图…'}</p>
      )}
      <figcaption>
        {node.type === 'diagram' ? 'Draw.io 图表' : String(node.attrs?.filename ?? '图片')}
        {node.attrs?.alt ? ` · ${String(node.attrs.alt)}` : ''}
      </figcaption>
    </figure>
  );
}
function MediaSide({ nodes, label }: { nodes: EditorBlock[]; label: string }) {
  return (
    <section>
      <h4>{label}</h4>
      {nodes.length ? (
        nodes.map((node, index) =>
          node.type === 'attachment' ? (
            <p key={index}>附件：{String(node.attrs?.filename ?? '')}</p>
          ) : (
            <MediaThumbnail key={index} node={node} />
          ),
        )
      ) : (
        <p>无</p>
      )}
    </section>
  );
}
function mediaSummary(before: EditorBlock[], after: EditorBlock[]) {
  if (!before.length) return '新增媒体';
  if (!after.length) return '删除媒体';
  const changes = new Set<string>();
  after.forEach(node => {
    const old = before.find(item => item.attrs?.blockId === node.attrs?.blockId);
    if (!old) {
      changes.add('新增媒体');
      return;
    }
    for (const key of ['assetId', 'sourceAssetId', 'previewAssetId'])
      if (old.attrs?.[key] !== node.attrs?.[key]) changes.add('内容替换');
    if (old.attrs?.widthPercent !== node.attrs?.widthPercent)
      changes.add(`宽度 ${String(old.attrs?.widthPercent ?? 100)}% → ${String(node.attrs?.widthPercent ?? 100)}%`);
    if (old.attrs?.alignment !== node.attrs?.alignment) changes.add('对齐调整');
    if (old.attrs?.alt !== node.attrs?.alt) changes.add('说明修改');
  });
  if (before.some(node => !after.some(item => item.attrs?.blockId === node.attrs?.blockId))) changes.add('删除媒体');
  return [...changes].join(' · ') || '媒体位置或属性调整';
}
export function AgentTextChanges({
  before,
  after,
  compact = false,
}: {
  before: { title: string; content: EditorDocument };
  after: { title: string; content: EditorDocument };
  compact?: boolean;
}) {
  const diff = useMemo(() => compareDocumentVersions(before, after), [before, after]);
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const count = diff.blocks.length + (diff.title ? 1 : 0);
  function navigate(next: number) {
    const index = Math.max(0, Math.min(count - 1, next));
    setActive(index);
    const target = root.current?.querySelectorAll<HTMLElement>('[data-change]')[index];
    target?.scrollIntoView({ block: 'start', behavior: 'auto' });
    const navigation = root.current?.querySelector<HTMLElement>('.agent-change-navigation');
    const viewport = root.current?.closest<HTMLElement>('.agent-preview-scroll');
    if (target && navigation && viewport) {
      const overlap = navigation.getBoundingClientRect().bottom + 12 - target.getBoundingClientRect().top;
      if (overlap > 0) viewport.scrollTop = Math.max(0, viewport.scrollTop - overlap);
    }
    target?.focus({ preventScroll: true });
  }
  return (
    <section ref={root} className={`agent-text-diff${compact ? ' is-compact' : ''}`} aria-label="文字修改明细">
      <div className="agent-change-navigation">
        <h3>{count ? `${count} 处修改` : '内容未改变'}</h3>
        {!compact && count > 0 && (
          <div>
            <Button
              variant="ghost"
              size="sm"
              disabled={active === 0}
              onClick={() => navigate(active - 1)}
              aria-label="上一处修改"
            >
              ↑
            </Button>
            <span aria-live="polite">
              {active + 1} / {count}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={active >= count - 1}
              onClick={() => navigate(active + 1)}
              aria-label="下一处修改"
            >
              ↓
            </Button>
          </div>
        )}
      </div>
      {!compact && count > 0 && (
        <p className="agent-diff-legend">
          <span>删除以删除线标记</span>
          <span>新增以下划线标记</span> · 未修改内容已省略
        </p>
      )}
      {diff.title && (
        <article data-change tabIndex={-1} className="agent-change-card">
          <h4>标题修改</h4>
          <TextComparison before={diff.title.before} after={diff.title.after} />
        </article>
      )}
      {diff.blocks.map((block, index) => {
        const oldMedia = mediaNodes(block.before);
        const newMedia = mediaNodes(block.after);
        const oldText = block.before ? nodeText(block.before) : '';
        const newText = block.after ? nodeText(block.after) : '';
        return (
          <article data-change tabIndex={-1} className="agent-change-card" key={index}>
            <h4>
              {{ added: '新增', removed: '删除', modified: '修改', moved: '移动' }[block.kind]} · 第{' '}
              {block.afterPosition ?? block.beforePosition} 块
              {block.moved && block.kind !== 'moved' ? ' · 位置调整' : ''}
            </h4>
            {oldText || newText ? <TextComparison before={oldText} after={newText} /> : null}
            {oldText === newText && block.kind === 'modified' && !oldMedia.length && !newMedia.length && (
              <p>格式或区块属性发生变化，请在最终效果中检查。</p>
            )}
            {(oldMedia.length > 0 || newMedia.length > 0) && (
              <>
                <p>{mediaSummary(oldMedia, newMedia)}</p>
                {!compact && (
                  <div className="agent-media-comparison">
                    <MediaSide nodes={oldMedia} label="修改前" />
                    <MediaSide nodes={newMedia} label="修改后" />
                  </div>
                )}
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
