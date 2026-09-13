import { type EditorBlock, parseEditorDocument } from '@dontskb/editor';
import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { DocumentEditor } from '../editor/document-editor';
import { AgentTextChanges } from './agent-change-list';

export { AgentTextChanges } from './agent-change-list';
export interface PreviewPosition {
  scrollTop: number;
  view: 'changes' | 'result';
  originalOpen?: boolean;
}

import type { AgentProposal } from './agent-types';

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}
export function readAgentPreview(proposal: AgentProposal) {
  try {
    const preview = object(proposal.preview);
    const document = object(preview?.document);
    const before = object(preview?.before);
    if (!document) return null;
    const beforeContent = before?.content ? parseEditorDocument(before.content) : null;
    const previous = object(preview?.previous);
    const previousContent = previous?.content ? parseEditorDocument(previous.content) : null;
    return {
      previous: previousContent
        ? { title: typeof previous?.title === 'string' ? previous.title : '上一版', content: previousContent }
        : null,
      action: proposal.action ?? 'content',
      metadata: preview,
      title: typeof document.title === 'string' ? document.title : '无标题',
      after: document.content ? parseEditorDocument(document.content) : null,
      before:
        before && beforeContent
          ? { title: typeof before.title === 'string' ? before.title : '无标题', content: beforeContent }
          : null,
      changedBlocks: Array.isArray(preview?.changedBlockIds) ? preview.changedBlockIds.length : null,
    };
  } catch {
    return null;
  }
}
class PreviewBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFailure();
  }
  render() {
    return this.state.failed ? <p role="alert">内容预览无法显示，请重新生成提案。</p> : this.props.children;
  }
}
export function AgentPreview({
  proposal,
  onFailure,
  onReadyChange,
  position,
  onMediaFailureChange,
}: {
  proposal: AgentProposal;
  onFailure: () => void;
  onReadyChange: (ready: boolean) => void;
  position?: PreviewPosition | undefined;
  onMediaFailureChange?: ((failed: boolean) => void) | undefined;
}) {
  const preview = useMemo(() => readAgentPreview(proposal), [proposal.preview, proposal.action]);
  const [view, setView] = useState(position?.view ?? 'changes');
  const [originalOpen, setOriginalOpen] = useState(position?.originalOpen ?? false);
  const result = useMemo(() => (preview?.after ? { title: preview.title, content: preview.after } : null), [preview]);
  const root = useRef<HTMLDivElement>(null);
  const updateReady = useRef(() => {});
  useEffect(() => {
    const element = root.current;
    if (!element || !preview || (preview.action === 'content' && !preview.before)) {
      onReadyChange(false);
      return;
    }
    const imageCount = (node: EditorBlock): number =>
      (node.type === 'diagram' || node.type === 'assetImage' ? 1 : 0) +
      (node.content?.reduce((total, child) => total + imageCount(child), 0) ?? 0);
    const expected =
      (preview.after ? imageCount(preview.after) : 0) + (preview.before ? imageCount(preview.before.content) : 0);
    const mermaidCount = (node: EditorBlock): number =>
      (node.type === 'codeBlock' && String(node.attrs?.language).trim().toLowerCase() === 'mermaid' ? 1 : 0) +
      (node.content?.reduce((total, child) => total + mermaidCount(child), 0) ?? 0);
    const expectedMermaid =
      (preview.after ? mermaidCount(preview.after) : 0) + (preview.before ? mermaidCount(preview.before.content) : 0);
    const inspect = () => {
      const images = [...element.querySelectorAll('img')];
      const diagrams = [...element.querySelectorAll('.code-block[data-language="mermaid"]')];
      // Node views and their SVG images mount asynchronously. An empty image list
      // must not count as a completed Mermaid preview before those views arrive.
      const mermaidReady =
        diagrams.length >= expectedMermaid &&
        diagrams.every(
          block => block.querySelector('[aria-label="查看源码"][aria-pressed="true"]') || block.querySelector('img'),
        );
      const mediaFailed = !!element.querySelector('.block-feedback-error');
      onMediaFailureChange?.(mediaFailed);
      onReadyChange(
        !!mermaidReady &&
          images.length >= expected &&
          images.every(image => image.complete && image.naturalWidth > 0) &&
          !mediaFailed,
      );
    };
    updateReady.current = inspect;
    const observer = new MutationObserver(inspect);
    observer.observe(element, { childList: true, subtree: true, attributes: true });
    inspect();
    return () => {
      observer.disconnect();
    };
  }, [preview, onReadyChange, onMediaFailureChange]);
  if (!preview) return <p role="alert">无法验证修改预览，不能确认此提案。</p>;
  return (
    <PreviewBoundary onFailure={onFailure}>
      <div className="agent-review-tabs state-switch" role="group" aria-label="预览视图">
        {(['changes', 'result'] as const).map(value => (
          <Button
            variant="ghost"
            className="state-switch-option aria-pressed:bg-selected aria-pressed:text-foreground"
            key={value}
            aria-pressed={view === value}
            onClick={() => {
              setView(value);
              if (position) position.view = value;
            }}
          >
            {value === 'changes' ? '修改对比' : '最终效果'}
          </Button>
        ))}
      </div>
      {preview.action !== 'content' && (
        <p className="agent-operation-summary">
          {{ create: '新建文章', move: '移动文章', trash: '移入回收站', restore: '从回收站恢复' }[preview.action]}
          {Array.isArray(preview.metadata?.targetPath) ? ` · ${preview.metadata.targetPath.join(' / ')}` : ''}
        </p>
      )}
      {Array.isArray(preview.metadata?.affectedPages) && preview.metadata.affectedPages.length > 0 && (
        <details className="agent-affected-pages">
          <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
            影响 {preview.metadata.affectedPages.length} 篇文章
          </summary>
          <ul>
            {preview.metadata.affectedPages.map((value, index) => {
              const page = object(value);
              return page ? (
                <li key={index}>
                  {String(page.title ?? '无标题')} ·{' '}
                  {Array.isArray(page.beforePath) ? page.beforePath.join(' / ') : '新建'} →{' '}
                  {Array.isArray(page.afterPath) ? page.afterPath.join(' / ') : ''}
                  {page.afterStatus === 'trashed' ? '（回收站）' : ''}
                </li>
              ) : null;
            })}
          </ul>
        </details>
      )}
      <div className="state-switch-panel" hidden={view !== 'changes'}>
        {preview.previous && result && (
          <details className="agent-previous-proposal">
            <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
              与上一版提案对比
            </summary>
            <AgentTextChanges before={preview.previous} after={result} />
          </details>
        )}
        {preview.before && result ? (
          <AgentTextChanges before={preview.before} after={result} />
        ) : (
          <p>这是页面操作，可切换到最终效果查看文章内容。</p>
        )}
      </div>
      <div
        ref={root}
        hidden={view !== 'result'}
        onLoadCapture={() => updateReady.current()}
        onErrorCapture={() => onReadyChange(false)}
        className="agent-preview-columns state-switch-panel"
      >
        <section className="agent-result-document">
          <h3>{preview.title}</h3>
          {preview.after ? (
            <DocumentEditor content={preview.after} editable={false} onChange={() => {}} ariaLabel="修改后预览" />
          ) : (
            <p>
              {preview.action === 'trash'
                ? '文章将移入回收站。'
                : preview.action === 'restore'
                  ? '文章将从回收站恢复。'
                  : '正文保持不变。'}
            </p>
          )}
        </section>
        <details
          className="agent-original-document"
          open={originalOpen}
          onToggle={event => {
            setOriginalOpen(event.currentTarget.open);
            if (position) position.originalOpen = event.currentTarget.open;
          }}
        >
          <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
            查看完整原文
          </summary>
          {preview.before ? (
            <>
              <h3>{preview.before.title}</h3>
              <DocumentEditor
                content={preview.before.content}
                editable={false}
                onChange={() => {}}
                ariaLabel="修改前原文"
              />
            </>
          ) : (
            <p>{preview.action === 'create' ? '此操作将新建文章。' : '此操作没有可显示的原文快照。'}</p>
          )}
        </details>
      </div>
    </PreviewBoundary>
  );
}
