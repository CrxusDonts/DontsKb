import type { EditorDocument } from '@dontskb/editor';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { QueryClientContext, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Hash, Plus, X } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { useWorkspaceLiveContent } from '../../workspace/workspace-live-content';
import { countDocumentCharacters } from '../document-contract';
import { TagEditor } from '../tags/tag-editor';
import {
  createDocumentTagsApi,
  type DocumentTag,
  type DocumentTagsApi,
  documentTagsMutationKey,
  documentTagsQueryKey,
  workspaceTagsQueryRoot,
} from '../tags/use-document-tags';
import { outgoingReferences, type ReferenceTargets } from './document-references';
import type { BacklinksState } from './use-backlinks';

function optimisticTagList(names: readonly string[]): readonly DocumentTag[] {
  const byNormalized = new Map<string, DocumentTag>();
  for (const raw of names) {
    const name = raw.trim();
    const normalizedName = name.toLocaleLowerCase();
    if (name.length > 0 && !byNormalized.has(normalizedName)) {
      byNormalized.set(normalizedName, { name, normalizedName });
    }
  }
  return [...byNormalized.values()];
}

function InlineDocumentTags({
  documentId,
  api,
  onOpenTag,
}: {
  documentId: string;
  api?: DocumentTagsApi | undefined;
  onOpenTag?: ((tag: string) => void) | undefined;
}) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const backendClient = useBackendClient();
  const queryClient = useQueryClient();
  const resolvedApi = useMemo(() => api ?? createDocumentTagsApi(backendClient), [api, backendClient]);
  const documentQueryKey = documentTagsQueryKey(documentId);
  const documentMutationKey = documentTagsMutationKey(documentId);
  const activeDocumentMutations = useIsMutating({ mutationKey: documentMutationKey });
  const documentQuery = useQuery({
    queryKey: documentQueryKey,
    queryFn: () => resolvedApi.listDocumentTags(documentId),
    enabled: activeDocumentMutations === 0,
    retry: false,
  });
  const replaceMutation = useMutation({
    mutationKey: documentMutationKey,
    mutationFn: (names: readonly string[]) => resolvedApi.replaceDocumentTags(documentId, names),
    onMutate: async names => {
      await queryClient.cancelQueries({ queryKey: documentQueryKey });
      const snapshot = queryClient.getQueryData<readonly DocumentTag[]>(documentQueryKey);
      queryClient.setQueryData<readonly DocumentTag[]>(documentQueryKey, optimisticTagList(names));
      return { snapshot };
    },
    onError: (_error, _names, context) => {
      queryClient.setQueryData(documentQueryKey, context?.snapshot);
    },
    onSuccess: savedTags => {
      queryClient.setQueryData(documentQueryKey, savedTags);
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspaceTagsQueryRoot }),
      ]);
    },
  });
  const items = documentQuery.data ?? [];
  const isSaving = activeDocumentMutations > 0 || replaceMutation.isPending;

  const removeTag = (normalizedName: string) => {
    if (isSaving) return;
    const remaining = items.filter(item => item.normalizedName !== normalizedName).map(item => item.name);
    void replaceMutation.mutateAsync(remaining).catch(() => undefined);
  };

  return (
    <div className="inline-flex min-h-5 flex-wrap items-center gap-1.5" aria-label="页面标签">
      {!documentQuery.isPending &&
        !documentQuery.error &&
        items.map(tag => (
          <span
            key={tag.normalizedName}
            className="inline-flex h-5 max-w-44 items-center gap-0.5 rounded-full bg-kb-tint/60 pl-2 pr-1 text-[11.5px] leading-none text-kb-tint-fg transition-colors duration-(--kb-dur-fast) hover:bg-kb-tint"
          >
            {onOpenTag ? (
              <button
                type="button"
                className="inline-flex min-w-0 cursor-pointer items-center gap-0.5 truncate border-0 bg-transparent p-0 font-[inherit] text-[inherit] text-inherit focus-visible:outline-kb-primary"
                onClick={() => onOpenTag(tag.normalizedName)}
              >
                <Hash size={10} aria-hidden="true" className="shrink-0 opacity-75" />
                <span className="truncate">{tag.name}</span>
              </button>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-0.5 truncate">
                <Hash size={10} aria-hidden="true" className="shrink-0 opacity-75" />
                <span className="truncate">{tag.name}</span>
              </span>
            )}
            <button
              type="button"
              aria-label={`移除标签：${tag.name}`}
              disabled={isSaving}
              onClick={() => removeTag(tag.normalizedName)}
              className="inline-grid size-4 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-kb-tint-fg/75 transition-colors hover:bg-kb-surface/70 hover:text-kb-tint-fg disabled:opacity-40"
            >
              <X size={10} aria-hidden="true" />
            </button>
          </span>
        ))}

      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="添加或管理标签"
            className="inline-flex h-5 cursor-pointer items-center gap-0.5 rounded-full border-0 bg-transparent px-1.5 font-[inherit] text-[11.5px] leading-none text-kb-fg-faint transition-colors duration-(--kb-dur-fast) hover:bg-kb-subtle hover:text-kb-fg focus-visible:outline-kb-primary"
          >
            <Plus size={11} aria-hidden="true" />
            <span>标签</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label="管理页面标签"
          className="w-72 p-3 pt-1"
          onEscapeKeyDown={event => {
            if (isImeComposing(event)) event.preventDefault();
          }}
        >
          <TagEditor key={documentId} documentId={documentId} api={api} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function ReferencesSummary({
  documentId,
  content,
  targets,
  backlinks,
  tagsApi,
  showTags = false,
  onOpenTag,
  onOpen,
}: {
  documentId: string;
  content?: EditorDocument | undefined;
  targets?: ReferenceTargets | undefined;
  backlinks?: BacklinksState | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  showTags?: boolean | undefined;
  onOpenTag?: ((tag: string) => void) | undefined;
  onOpen: (tab: 'References' | 'Backlinks') => void;
}) {
  const queryClient = useContext(QueryClientContext);
  const live = useWorkspaceLiveContent(documentId);
  const current = live?.documentContent ?? content;
  const currentTargets = live?.referenceTargets ?? targets;
  const incoming = live?.backlinks ?? backlinks;
  const outgoingCount = useMemo(
    () =>
      current && currentTargets && !currentTargets.isPending && !currentTargets.error
        ? outgoingReferences(documentId, current, currentTargets.items, getPlatform().apiOrigin).length
        : undefined,
    [documentId, current, currentTargets],
  );
  const incomingCount =
    incoming && !incoming.isPending && !incoming.error
      ? new Set(incoming.items.map(item => item.sourceDocumentId)).size
      : undefined;
  const characters = useMemo(() => (current ? countDocumentCharacters(current) : undefined), [current]);
  const pending = characters === undefined || outgoingCount === undefined || incomingCount === undefined;
  const failed = Boolean(currentTargets?.error || incoming?.error);
  const renderInlineTags = queryClient !== null && (showTags || tagsApi !== undefined);

  if (pending) {
    if (failed) return null;
    return (
      <div aria-hidden="true" className="mb-[22px] flex min-h-5 items-center gap-3">
        <Skeleton className="h-3.5 w-14 rounded-full bg-kb-subtle" />
      </div>
    );
  }
  return (
    <div className="mb-[22px] flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs leading-normal text-kb-fg-muted kb-content-enter">
      <nav aria-label="页面引用关系" className="inline-flex flex-wrap items-center gap-3">
        <span className="tabular-nums">{characters.toLocaleString('zh-CN')} 字</span>
        {outgoingCount > 0 && (
          <button
            type="button"
            className="cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-0.5 font-[inherit] text-[inherit] tabular-nums text-kb-accent transition-colors duration-(--kb-dur-fast) hover:bg-kb-accent-soft hover:text-kb-accent-fg focus-visible:outline-kb-primary pointer-coarse:min-h-11"
            onClick={() => onOpen('References')}
          >
            {outgoingCount} 个引用
          </button>
        )}
        {incomingCount > 0 && (
          <button
            type="button"
            className="cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-0.5 font-[inherit] text-[inherit] tabular-nums text-kb-accent transition-colors duration-(--kb-dur-fast) hover:bg-kb-accent-soft hover:text-kb-accent-fg focus-visible:outline-kb-primary pointer-coarse:min-h-11"
            onClick={() => onOpen('Backlinks')}
          >
            {incomingCount} 个反向链接
          </button>
        )}
      </nav>
      {renderInlineTags && <InlineDocumentTags documentId={documentId} api={tagsApi} onOpenTag={onOpenTag} />}
    </div>
  );
}
