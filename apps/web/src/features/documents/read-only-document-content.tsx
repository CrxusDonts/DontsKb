import {
  type EditorBlock,
  type EditorDocument,
  documentLinkTarget,
  extractPlainText,
  isEditorColor,
} from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Check, Copy, FileText, Paperclip } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { normalizeSyntaxLanguage, syntaxLanguageLabel } from '@dontskb/editor/browser/syntax-languages';
import { MermaidPreview } from '../editor/node-views/mermaid-preview';
import { isDontskbRichBlockLanguage, RichBlockView, richBlockKindLabel } from '../rich-blocks';

function isSafeExternalHref(href: string): boolean {
  try {
    const parsed = new URL(href, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function renderInlineMarks(
  node: EditorBlock,
  key: string,
  onNavigateInternal: (id: string, block?: string) => void,
): ReactNode {
  let content: ReactNode = node.text ?? '';
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case 'bold':
        content = <strong>{content}</strong>;
        break;
      case 'italic':
        content = <em>{content}</em>;
        break;
      case 'underline':
        content = <u>{content}</u>;
        break;
      case 'strike':
        content = <s>{content}</s>;
        break;
      case 'code':
        content = (
          <code className="rounded bg-kb-subtle px-1 py-0.5 font-mono text-[0.875em] text-kb-fg">{content}</code>
        );
        break;
      case 'textColor': {
        const color =
          typeof mark.attrs?.color === 'string' && isEditorColor(mark.attrs.color) ? mark.attrs.color : null;
        if (color) {
          content = (
            <span data-text-color={color} style={{ color }}>
              {content}
            </span>
          );
        }
        break;
      }
      case 'highlight': {
        const color =
          typeof mark.attrs?.color === 'string' && isEditorColor(mark.attrs.color, true) ? mark.attrs.color : null;
        content = color ? (
          <mark data-color={color} className="rounded px-0.5 text-inherit" style={{ backgroundColor: color }}>
            {content}
          </mark>
        ) : (
          <mark className="rounded bg-kb-tint px-0.5 text-inherit">{content}</mark>
        );
        break;
      }
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
        const target = documentLinkTarget(href, getPlatform().apiOrigin);
        if (href && isSafeExternalHref(href)) {
          content = (
            <a
              href={href}
              target={target ? undefined : '_blank'}
              onClick={event => {
                if (target && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                  event.preventDefault();
                  onNavigateInternal(target.documentId, target.block);
                }
              }}
              rel="noreferrer noopener"
              className="text-kb-accent underline decoration-kb-accent/40 underline-offset-2 hover:text-kb-accent-fg hover:decoration-kb-accent"
            >
              {content}
            </a>
          );
        }
        break;
      }
      default:
        break;
    }
  }
  return <span key={key}>{content}</span>;
}

function ReadOnlyCodeBlock({
  node,
  blockId,
  children,
}: {
  node: EditorBlock;
  blockId?: string | undefined;
  children: ReactNode;
}) {
  const rawLanguage = typeof node.attrs?.language === 'string' && node.attrs.language ? node.attrs.language : undefined;
  const language = normalizeSyntaxLanguage(rawLanguage);
  const isMermaid = language === 'mermaid';
  const isRichBlock = isDontskbRichBlockLanguage(language);
  const isVisualBlock = isMermaid || isRichBlock;
  const text = (node.content ?? []).map(child => child.text ?? '').join('');
  const [view, setView] = useState<'visual' | 'source'>(() => (text.trim() ? 'visual' : 'source'));
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | null>(null);

  useEffect(() => {
    setCopyStatus(null);
  }, [text]);

  useEffect(() => {
    if (copyStatus !== 'copied') return;
    const timer = setTimeout(() => setCopyStatus(null), 2500);
    return () => clearTimeout(timer);
  }, [copyStatus]);

  const widthPercent =
    typeof node.attrs?.widthPercent === 'number' && Number.isFinite(node.attrs.widthPercent)
      ? Math.max(20, Math.min(100, Math.round(node.attrs.widthPercent)))
      : 100;
  const alignment =
    node.attrs?.alignment === 'center' || node.attrs?.alignment === 'right' ? node.attrs.alignment : 'left';
  const blockHeight =
    typeof node.attrs?.blockHeight === 'number' && Number.isFinite(node.attrs.blockHeight)
      ? Math.max(160, Math.min(1600, Math.round(node.attrs.blockHeight)))
      : undefined;
  const alignClass = alignment === 'center' ? 'mx-auto' : alignment === 'right' ? 'ml-auto' : '';
  const frameStyle: CSSProperties = {
    ...(widthPercent < 100 ? { width: `${widthPercent}%` } : {}),
    ...(blockHeight != null ? { height: blockHeight } : {}),
  };

  if (!isVisualBlock) {
    return (
      <pre
        data-blockid={blockId}
        data-language={language || undefined}
        style={frameStyle}
        className={`my-3 max-w-full overflow-auto rounded-kb-card border border-kb-line-strong bg-kb-code-bg p-4 font-kb-mono text-[13px] leading-relaxed text-kb-code-fg ${alignClass}`}
      >
        {rawLanguage && (
          <div className="mb-2 text-[11px] uppercase tracking-wider text-kb-code-muted">{rawLanguage}</div>
        )}
        <code>{children}</code>
      </pre>
    );
  }

  const kindLabel = isMermaid ? 'Mermaid' : richBlockKindLabel(language);
  const copySource = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  };

  return (
    <div
      data-blockid={blockId}
      data-language={language}
      data-alignment={alignment}
      style={frameStyle}
      className={`my-3 flex max-w-full flex-col overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface text-kb-fg ${alignClass}`}
    >
      <div className="flex min-w-0 shrink-0 items-center justify-between gap-2 border-b border-kb-line bg-kb-sidebar px-3 py-1.5 font-kb-ui text-[12px] text-kb-fg-muted">
        <Segmented
          size="sm"
          aria-label={isMermaid ? 'Mermaid 显示方式' : `${kindLabel}显示方式`}
          value={view}
          onValueChange={setView}
          options={
            isMermaid
              ? [
                  { value: 'visual', label: '查看图表' },
                  { value: 'source', label: '查看源码' },
                ]
              : [
                  { value: 'visual', label: '视图' },
                  { value: 'source', label: '源码' },
                ]
          }
        />
        <div className="flex items-center gap-1.5">
          <span className="font-kb-mono text-[11px] text-kb-fg-faint">
            {isMermaid ? 'Mermaid' : syntaxLanguageLabel(language)}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="复制源码"
            className="h-7 gap-1 px-2 text-[12px] text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg"
            onClick={() => void copySource()}
          >
            {copyStatus === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copyStatus === 'copied' ? '已复制' : '复制'}</span>
          </Button>
        </div>
      </div>
      {copyStatus === 'failed' ? (
        <p
          className="m-0 border-b border-kb-danger/30 bg-kb-danger-tint px-3 py-1.5 text-xs text-kb-danger"
          role="alert"
        >
          复制失败，请切换到源码后手动复制
        </p>
      ) : null}
      <div className={`min-h-0 flex-1 ${blockHeight != null ? 'overflow-auto' : ''}`}>
        {view === 'visual' ? (
          isMermaid ? (
            <div className="p-3">
              <MermaidPreview source={text} />
            </div>
          ) : (
            <RichBlockView language={language} source={text} />
          )
        ) : (
          <pre className="m-0 overflow-x-auto bg-kb-code-bg p-4 font-kb-mono text-[13px] leading-relaxed text-kb-code-fg">
            <code>{text}</code>
          </pre>
        )}
      </div>
    </div>
  );
}

function renderBlock(
  node: EditorBlock,
  key: string,
  onNavigateInternal: (documentId: string, blockId?: string) => void,
  depth = 0,
): ReactNode {
  if (depth > 32) return null;
  const blockId = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : undefined;
  const children = (node.content ?? []).map((child, index) =>
    renderBlock(child, `${key}-${index}`, onNavigateInternal, depth + 1),
  );

  switch (node.type) {
    case 'text':
      return renderInlineMarks(node, key, onNavigateInternal);
    case 'hardBreak':
      return <br key={key} />;
    case 'internalLink': {
      const targetId = typeof node.attrs?.targetDocumentId === 'string' ? node.attrs.targetDocumentId : '';
      const targetBlock = typeof node.attrs?.targetBlockId === 'string' ? node.attrs.targetBlockId : undefined;
      const label = typeof node.attrs?.label === 'string' && node.attrs.label ? node.attrs.label : '引用页面';
      if (!targetId) return <span key={key}>{label}</span>;
      return (
        <button
          key={key}
          type="button"
          onClick={() => onNavigateInternal(targetId, targetBlock)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-kb-menu-item border border-kb-accent/20 bg-kb-accent-soft px-1.5 py-0.5 align-baseline text-[0.9em] text-kb-accent-fg transition-colors hover:border-kb-accent/40"
        >
          <FileText size={12} aria-hidden="true" className="shrink-0" />
          <span>{label}</span>
        </button>
      );
    }
    case 'paragraph':
      return (
        <p key={key} data-blockid={blockId} className="my-2.5 min-h-[1.5em] leading-[1.8] text-kb-fg">
          {children.length > 0 ? children : <br />}
        </p>
      );
    case 'heading': {
      const level = typeof node.attrs?.level === 'number' ? Math.min(6, Math.max(1, node.attrs.level)) : 2;
      const headingClass =
        level === 1
          ? 'mt-7 mb-3 font-kb-serif text-[24px] leading-snug font-semibold tracking-tight'
          : level === 2
            ? 'mt-6 mb-2.5 font-kb-serif text-[20px] leading-snug font-semibold tracking-tight'
            : 'mt-5 mb-2 font-kb-serif text-[16.5px] leading-snug font-semibold';
      if (level === 1)
        return (
          <h1 key={key} data-blockid={blockId} className={headingClass}>
            {children}
          </h1>
        );
      if (level === 2)
        return (
          <h2 key={key} data-blockid={blockId} className={headingClass}>
            {children}
          </h2>
        );
      if (level === 3)
        return (
          <h3 key={key} data-blockid={blockId} className={headingClass}>
            {children}
          </h3>
        );
      return (
        <h4 key={key} data-blockid={blockId} className={headingClass}>
          {children}
        </h4>
      );
    }
    case 'bulletList':
      return (
        <ul key={key} data-blockid={blockId} className="my-2.5 list-disc space-y-1 pl-6">
          {children}
        </ul>
      );
    case 'orderedList':
      return (
        <ol key={key} data-blockid={blockId} className="my-2.5 list-decimal space-y-1 pl-6">
          {children}
        </ol>
      );
    case 'listItem':
      return (
        <li key={key} data-blockid={blockId} className="[&>p]:my-1">
          {children}
        </li>
      );
    case 'taskList':
      return (
        <ul key={key} data-blockid={blockId} className="my-2.5 list-none space-y-1.5 pl-1">
          {children}
        </ul>
      );
    case 'taskItem': {
      const checked = Boolean(node.attrs?.checked);
      return (
        <li key={key} data-blockid={blockId} className="flex items-start gap-2 [&>div>p]:my-0">
          <input type="checkbox" checked={checked} readOnly tabIndex={-1} className="mt-1.5 accent-kb-accent" />
          <div className={checked ? 'min-w-0 flex-1 text-kb-fg-muted line-through' : 'min-w-0 flex-1'}>{children}</div>
        </li>
      );
    }
    case 'blockquote':
      return (
        <blockquote
          key={key}
          data-blockid={blockId}
          className="my-3 rounded-r-kb-control border-l-[2.5px] border-kb-line-strong bg-kb-sidebar/65 py-2 pr-4 pl-4 text-kb-fg-muted [&>p]:my-1"
        >
          {children}
        </blockquote>
      );
    case 'callout': {
      const kind = node.attrs?.kind;
      const tone =
        kind === 'warning'
          ? 'border-kb-warning/25 border-l-kb-warning bg-kb-warning-tint'
          : kind === 'tip'
            ? 'border-kb-accent/20 border-l-kb-accent bg-kb-accent-soft/60'
            : 'border-kb-line/75 border-l-kb-fg-muted bg-kb-panel';
      return (
        <div
          key={key}
          data-blockid={blockId}
          className={`my-3 rounded-kb-card border border-l-[3px] px-4 py-3 text-[14.5px] [&>p]:my-1 ${tone}`}
        >
          {children}
        </div>
      );
    }
    case 'codeBlock':
      return (
        <ReadOnlyCodeBlock key={key} node={node} blockId={blockId}>
          {children}
        </ReadOnlyCodeBlock>
      );
    case 'horizontalRule':
      return <hr key={key} className="my-6 border-0 border-t border-kb-line" />;
    case 'table':
      return (
        <div
          key={key}
          data-blockid={blockId}
          className="my-4 overflow-x-auto rounded-kb-card border border-kb-line bg-kb-surface"
        >
          <table className="w-full border-collapse border-hidden text-[13.5px]">
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    case 'tableRow':
      return <tr key={key}>{children}</tr>;
    case 'tableHeader':
      return (
        <th key={key} className="border border-kb-line bg-kb-sidebar px-3 py-2 text-left text-[12.5px] font-semibold">
          {children}
        </th>
      );
    case 'tableCell':
      return (
        <td key={key} className="border border-kb-line px-3 py-2 align-top [&>p]:my-0.5">
          {children}
        </td>
      );
    case 'columns':
      return (
        <div key={key} data-blockid={blockId} className="my-3 grid gap-4 md:grid-cols-2">
          {children}
        </div>
      );
    case 'column':
      return (
        <div key={key} className="min-w-0 rounded-kb-card border border-kb-line bg-kb-surface p-3">
          {children}
        </div>
      );
    case 'details':
      return (
        <details
          key={key}
          data-blockid={blockId}
          open
          className="my-3 rounded-kb-card border border-kb-line bg-kb-surface p-3"
        >
          {children}
        </details>
      );
    case 'detailsSummary':
      return (
        <summary key={key} className="cursor-pointer font-medium text-kb-fg">
          {children}
        </summary>
      );
    case 'detailsContent':
      return (
        <div key={key} className="mt-2 border-l-2 border-kb-line pl-3 text-kb-fg-muted [&>p]:my-1">
          {children}
        </div>
      );
    case 'assetImage':
    case 'attachment':
    case 'diagram':
    case 'htmlEmbed': {
      const label =
        (typeof node.attrs?.title === 'string' && node.attrs.title) ||
        (typeof node.attrs?.alt === 'string' && node.attrs.alt) ||
        (typeof node.attrs?.filename === 'string' && node.attrs.filename) ||
        (node.type === 'assetImage'
          ? '图片'
          : node.type === 'diagram'
            ? '图表'
            : node.type === 'htmlEmbed'
              ? '嵌入 HTML'
              : '附件');
      return (
        <div
          key={key}
          data-blockid={blockId}
          className="my-3 flex items-center gap-2 rounded-kb-card border border-kb-line bg-kb-surface px-3.5 py-2.5 text-[13px] text-kb-fg-muted"
        >
          <Paperclip size={14} aria-hidden="true" className="shrink-0 text-kb-primary" />
          <span className="truncate font-medium text-kb-fg">{label}</span>
        </div>
      );
    }
    default:
      return children.length > 0 ? (
        <div key={key} data-blockid={blockId}>
          {children}
        </div>
      ) : null;
  }
}

export function ReadOnlyDocumentContent({
  content,
  targetBlockId,
  onNavigateInternal,
}: {
  content: EditorDocument;
  targetBlockId?: string | undefined;
  onNavigateInternal: (documentId: string, blockId?: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!targetBlockId) return;
    const target = containerRef.current?.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(targetBlockId)}"]`);
    target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [targetBlockId, content]);

  const blocks = content.content ?? [];
  const hasVisibleText = extractPlainText(content).trim().length > 0 || blocks.some(b => b.type !== 'paragraph');

  if (!hasVisibleText) {
    return <p className="my-4 text-[14px] text-kb-fg-muted">此页面暂无正文内容。</p>;
  }

  return (
    <div ref={containerRef} aria-label="就地预览正文" className="text-[15.5px] leading-[1.8] text-kb-fg">
      {blocks.map((block, index) => renderBlock(block, `block-${index}`, onNavigateInternal))}
    </div>
  );
}
