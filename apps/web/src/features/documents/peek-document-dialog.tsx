import { BackendApiError } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Hash, X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import { useReadingFontPreference } from '../workspace/reading-preference';
import { countDocumentCharacters, formatDocumentAncestorPath, formatShortDateTime } from './document-contract';
import { ReadOnlyDocumentContent } from './read-only-document-content';
import { createDocumentTagsApi, type DocumentTagsApi, documentTagsQueryKey } from './tags/use-document-tags';
import { type DocumentApi, DocumentNotFoundError, useDocumentApi } from './use-document';

export { PeekDocumentContext, type PeekDocumentController } from './peek-document-context';

export interface PeekDocumentDialogProps {
  documentId: string | null;
  targetBlockId?: string | undefined;
  api?: DocumentApi | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onClose: () => void;
  onOpenFullPage: (documentId: string, blockId?: string) => void | Promise<void>;
  onPeekDocument?: ((documentId: string, blockId?: string) => void) | undefined;
}

export function PeekDocumentDialog({
  documentId,
  targetBlockId,
  api,
  tagsApi,
  onClose,
  onOpenFullPage,
  onPeekDocument,
}: PeekDocumentDialogProps) {
  const backendClient = useBackendClient();
  const documentApi = useDocumentApi(api);
  const resolvedTagsApi = useMemo(() => tagsApi ?? createDocumentTagsApi(backendClient), [backendClient, tagsApi]);
  const displayTitle = useDocumentDisplayTitle();
  const [readingFont] = useReadingFontPreference();
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [documentId]);

  const documentQuery = useQuery({
    queryKey: queryKeys.documents.detail(documentId ?? ''),
    queryFn: ({ signal }) => documentApi.getDocument(documentId!, signal),
    enabled: documentId !== null,
    staleTime: 0,
    retry: false,
  });

  const checkingAccess = documentQuery.isPending || !documentQuery.isFetchedAfterMount;

  const treeQuery = useQuery({
    queryKey: queryKeys.documents.tree,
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
    return formatDocumentAncestorPath(
      treeQuery.data,
      documentId,
      parent => displayTitle(parent.id, parent.title, parent.previewText ?? '', parent.ownerId),
      '个人空间',
    );
  }, [displayTitle, documentId, treeQuery.data]);

  const characters = useMemo(
    () => (documentQuery.data ? countDocumentCharacters(documentQuery.data.content) : undefined),
    [documentQuery.data],
  );
  const formattedUpdatedAt = formatShortDateTime(documentQuery.data?.updatedAt);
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
        className="flex h-[min(84dvh,780px)] max-h-[calc(100dvh-2rem)] max-w-[820px] flex-col gap-0 overflow-hidden rounded-kb-hero-panel kb-reading-sheet p-0"
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b-[0.5px] border-kb-hairline bg-kb-well/35 px-5">
          <div className="flex min-w-0 items-center gap-2 text-[12px] text-kb-ink-2">
            <Badge tone="neutral" className="shrink-0 text-[11px]">
              就地预览
            </Badge>
            <span className="truncate" data-peek-path>
              {path}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {documentId && !checkingAccess && documentQuery.isSuccess && (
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
            <IconButton variant="glass" label="关闭预览" icon={<X aria-hidden="true" />} onClick={onClose} />
          </div>
        </div>

        <div ref={scrollBodyRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-10">
          {checkingAccess ? (
            <>
              <DialogTitle className="sr-only">正在加载页面预览</DialogTitle>
              <LoadingPlaceholder article label="正在加载页面预览…" />
            </>
          ) : documentQuery.isError || !documentQuery.data ? (
            <div className="py-8 text-center" role="alert">
              <DialogTitle className="pr-0 text-[18px]">无法预览此页面</DialogTitle>
              <p className="mt-2 mb-4 text-[13px] text-kb-fg-muted">
                {documentQuery.error instanceof DocumentNotFoundError
                  ? '此页面已删除或你没有访问权限。'
                  : documentQuery.error instanceof BackendApiError && documentQuery.error.status === 403
                    ? '你没有权限查看此页面。'
                    : '暂时无法读取页面，请重试。'}
              </p>
              <Button type="button" onClick={() => void documentQuery.refetch()}>
                重试加载
              </Button>
            </div>
          ) : (
            <article className="mx-auto max-w-[680px]">
              <DialogTitle
                className={`m-0 pr-0 text-[28px] leading-[1.25] font-semibold tracking-tight text-kb-ink ${readingFont === 'serif' ? 'font-kb-serif' : ''}`}
              >
                {resolvedTitle}
              </DialogTitle>

              <div
                data-peek-meta
                className="mt-3 mb-6 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b-[0.5px] border-kb-hairline pb-4 text-xs text-kb-ink-2"
              >
                {characters !== undefined && (
                  <span className="tabular-nums">{characters.toLocaleString('zh-CN')} 字</span>
                )}
                {formattedUpdatedAt && (
                  <time dateTime={documentQuery.data.updatedAt} className="tabular-nums">
                    更新于 {formattedUpdatedAt}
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
