import { type EditorBlock, type EditorDocument, extractPlainText } from '@dontskb/editor';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FileText, Hash, Paperclip, X } from 'lucide-react';
import { createContext, type ReactNode, useEffect, useMemo, useRef } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { isImeComposing } from '../../ui/ime';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import { documentAncestors } from '../workspace/navigation/document-breadcrumbs';
import { documentTreeQueryKey } from '../workspace/tree/use-document-tree';
import { createDocumentTagsApi, type DocumentTagsApi, documentTagsQueryKey } from './tags/use-document-tags';
import { type DocumentApi, useDocumentApi } from './use-document';

export interface PeekDocumentController {
  openPeek: (documentId: string, blockId?: string) => void;
}

export const PeekDocumentContext = createContext<PeekDocumentController | null>(null);

export interface PeekDocumentDialogProps {
  documentId: string | null;
  targetBlockId?: string | undefined;
  api?: DocumentApi | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  workspaceId?: string | undefined;
  onClose: () => void;
  onOpenFullPage: (documentId: string, blockId?: string) => void | Promise<void>;
  onPeekDocument?: ((documentId: string, blockId?: string) => void) | undefined;
}

const updatedAtFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function isSafeExternalHref(href: string): boolean {
  try {
    const parsed = new URL(href, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function renderInlineMarks(node: EditorBlock, key: string): ReactNode {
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
      case 'highlight':
        content = <mark className="rounded bg-kb-tint px-0.5 text-inherit">{content}</mark>;
        break;
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
        if (href && isSafeExternalHref(href)) {
          content = (
            <a
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              className="text-kb-primary underline decoration-kb-primary/40 underline-offset-2 hover:decoration-kb-primary"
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
      return renderInlineMarks(node, key);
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
          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-kb-line bg-kb-subtle/70 px-1.5 py-0.5 align-baseline text-[0.9em] text-kb-primary transition-colors hover:bg-kb-tint hover:text-kb-tint-fg"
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
          ? 'mt-7 mb-3 text-[24px] leading-snug font-semibold tracking-tight'
          : level === 2
            ? 'mt-6 mb-2.5 text-[20px] leading-snug font-semibold tracking-tight'
            : 'mt-5 mb-2 text-[16.5px] leading-snug font-semibold';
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
          <input type="checkbox" checked={checked} readOnly tabIndex={-1} className="mt-1.5 accent-kb-primary" />
          <div className={checked ? 'min-w-0 flex-1 text-kb-fg-muted line-through' : 'min-w-0 flex-1'}>{children}</div>
        </li>
      );
    }
    case 'blockquote':
      return (
        <blockquote
          key={key}
          data-blockid={blockId}
          className="my-3 rounded-r-lg border-l-[3px] border-kb-primary/45 bg-kb-subtle/45 py-1.5 pr-4 pl-4 text-kb-fg-muted [&>p]:my-1"
        >
          {children}
        </blockquote>
      );
    case 'callout':
      return (
        <div
          key={key}
          data-blockid={blockId}
          className="my-3 rounded-xl border border-kb-line bg-kb-subtle/60 px-4 py-3 text-[14.5px] [&>p]:my-1"
        >
          {children}
        </div>
      );
    case 'codeBlock': {
      const language =
        typeof node.attrs?.language === 'string' && node.attrs.language ? node.attrs.language : undefined;
      return (
        <pre
          key={key}
          data-blockid={blockId}
          className="my-3 overflow-x-auto rounded-xl border border-kb-line bg-kb-subtle/75 p-4 font-mono text-[13px] leading-relaxed text-kb-fg"
        >
          {language && <div className="mb-2 text-[11px] uppercase tracking-wider text-kb-fg-faint">{language}</div>}
          <code>{children}</code>
        </pre>
      );
    }
    case 'horizontalRule':
      return <hr key={key} className="my-6 border-0 border-t border-kb-line" />;
    case 'table':
      return (
        <div key={key} data-blockid={blockId} className="my-4 overflow-x-auto">
          <table className="w-full border-collapse text-[13.5px]">
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    case 'tableRow':
      return <tr key={key}>{children}</tr>;
    case 'tableHeader':
      return (
        <th key={key} className="border border-kb-line bg-kb-subtle/60 px-3 py-2 text-left font-semibold">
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
        <div key={key} className="min-w-0">
          {children}
        </div>
      );
    case 'details':
      return (
        <details key={key} data-blockid={blockId} open className="my-3 rounded-xl border border-kb-line p-3">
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
        <div key={key} className="mt-2 [&>p]:my-1">
          {children}
        </div>
      );
    case 'image':
    case 'fileAttachment':
    case 'diagram':
    case 'htmlBlock': {
      const label =
        (typeof node.attrs?.title === 'string' && node.attrs.title) ||
        (typeof node.attrs?.alt === 'string' && node.attrs.alt) ||
        (typeof node.attrs?.filename === 'string' && node.attrs.filename) ||
        (node.type === 'image'
          ? '图片'
          : node.type === 'diagram'
            ? '图表'
            : node.type === 'htmlBlock'
              ? '嵌入 HTML'
              : '附件');
      return (
        <div
          key={key}
          data-blockid={blockId}
          className="my-3 flex items-center gap-2 rounded-xl border border-kb-line bg-kb-subtle/50 px-3.5 py-2.5 text-[13px] text-kb-fg-muted"
        >
          <Paperclip size={14} aria-hidden="true" className="shrink-0" />
          <span className="truncate">{label}</span>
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

function ReadOnlyDocumentContent({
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

export function PeekDocumentDialog({
  documentId,
  targetBlockId,
  api,
  tagsApi,
  workspaceId,
  onClose,
  onOpenFullPage,
  onPeekDocument,
}: PeekDocumentDialogProps) {
  const backendClient = useBackendClient();
  const documentApi = useDocumentApi(api);
  const resolvedTagsApi = useMemo(() => tagsApi ?? createDocumentTagsApi(backendClient), [backendClient, tagsApi]);
  const displayTitle = useDocumentDisplayTitle();

  const documentQuery = useQuery({
    queryKey: queryKeys.documents.detail(documentId ?? ''),
    queryFn: ({ signal }) => documentApi.getDocument(documentId!, signal),
    enabled: documentId !== null,
    staleTime: 30_000,
    retry: false,
  });

  const treeQuery = useQuery({
    queryKey: documentTreeQueryKey,
    queryFn: () => documentApi.listDocumentTree(),
    enabled: documentId !== null,
    staleTime: 30_000,
    retry: false,
  });

  const tagsQuery = useQuery({
    queryKey: documentTagsQueryKey(documentId ?? ''),
    queryFn: () => resolvedTagsApi.listDocumentTags(documentId!),
    enabled: documentId !== null,
    staleTime: 30_000,
    retry: false,
  });

  const path = useMemo(() => {
    if (!documentId || !treeQuery.data) return '个人空间';
    const items = treeQuery.data.filter(
      item =>
        workspaceId === undefined ||
        (item.workspaceId === undefined && item.ownerId === undefined) ||
        (item.ownerId ?? item.workspaceId) === workspaceId,
    );
    const ancestors = documentAncestors(items, documentId);
    if (ancestors.length === 0) return '个人空间';
    return ancestors
      .map(parent => displayTitle(parent.id, parent.title, parent.previewText ?? '', parent.workspaceId))
      .join(' / ');
  }, [displayTitle, documentId, treeQuery.data, workspaceId]);

  const characters = useMemo(
    () =>
      documentQuery.data
        ? Array.from(extractPlainText(documentQuery.data.content).replace(/\s/g, '')).length
        : undefined,
    [documentQuery.data],
  );

  const resolvedTitle = documentQuery.data?.title || '未命名页面';

  return (
    <Dialog
      open={documentId !== null}
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        size="lg"
        showCloseButton={false}
        aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        className="kb-glass flex h-[min(84dvh,780px)] max-h-[calc(100dvh-2rem)] max-w-[820px] flex-col gap-0 overflow-hidden p-0"
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-kb-line px-5">
          <div className="flex min-w-0 items-center gap-2 text-[12px] text-kb-fg-muted">
            <Badge tone="neutral" className="shrink-0 text-[11px]">
              就地预览
            </Badge>
            <span className="truncate" data-peek-path>
              {path}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {documentId && (
              <Button
                variant="primary"
                size="sm"
                type="button"
                onClick={() => {
                  const target = documentId;
                  const block = targetBlockId;
                  onClose();
                  void onOpenFullPage(target, block);
                }}
              >
                <ExternalLink size={14} aria-hidden="true" />
                在当前页打开
              </Button>
            )}
            <IconButton label="关闭预览" icon={<X aria-hidden="true" />} onClick={onClose} />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-10">
          {documentQuery.isPending ? (
            <>
              <DialogTitle className="sr-only">正在加载页面预览</DialogTitle>
              <LoadingPlaceholder article label="正在加载页面预览…" />
            </>
          ) : documentQuery.isError || !documentQuery.data ? (
            <div className="py-8 text-center" role="alert">
              <DialogTitle className="pr-0 text-[18px]">无法预览此页面</DialogTitle>
              <p className="mt-2 mb-4 text-[13px] text-kb-fg-muted">页面可能已删除、无访问权限或网络暂不可用。</p>
              <Button type="button" onClick={() => void documentQuery.refetch()}>
                重试加载
              </Button>
            </div>
          ) : (
            <article className="mx-auto max-w-[680px]">
              <DialogTitle className="m-0 pr-0 text-[26px] leading-tight font-[650] tracking-tight text-kb-fg">
                {resolvedTitle}
              </DialogTitle>

              <div
                data-peek-meta
                className="mt-3 mb-6 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-kb-line/70 pb-4 text-xs text-kb-fg-muted"
              >
                {characters !== undefined && (
                  <span className="tabular-nums">{characters.toLocaleString('zh-CN')} 字</span>
                )}
                {documentQuery.data.updatedAt && (
                  <time dateTime={documentQuery.data.updatedAt} className="tabular-nums">
                    更新于 {updatedAtFormatter.format(new Date(documentQuery.data.updatedAt))}
                  </time>
                )}
                {(tagsQuery.data ?? []).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5" aria-label="页面标签">
                    {(tagsQuery.data ?? []).map(tag => (
                      <Badge key={tag.normalizedName} tone="primary" className="gap-0.5 text-[11px]">
                        <Hash size={10} aria-hidden="true" />
                        {tag.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <ReadOnlyDocumentContent
                content={documentQuery.data.content}
                targetBlockId={targetBlockId}
                onNavigateInternal={(nextId, nextBlockId) => {
                  if (onPeekDocument) {
                    onPeekDocument(nextId, nextBlockId);
                  } else {
                    onClose();
                    void onOpenFullPage(nextId, nextBlockId);
                  }
                }}
              />
            </article>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
