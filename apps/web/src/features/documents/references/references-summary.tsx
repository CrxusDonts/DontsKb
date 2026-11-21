import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useMemo } from 'react';
import { getPlatform } from '../../../platform/runtime';
import { useWorkspaceLiveContent } from '../../workspace/workspace-live-content';
import { outgoingReferences, type ReferenceTargets } from './document-references';
import type { BacklinksState } from './use-backlinks';

export function ReferencesSummary({
  documentId,
  content,
  targets,
  backlinks,
  onOpen,
}: {
  documentId: string;
  content?: EditorDocument | undefined;
  targets?: ReferenceTargets | undefined;
  backlinks?: BacklinksState | undefined;
  onOpen: (tab: 'References' | 'Backlinks') => void;
}) {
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
  const characters = useMemo(
    () => (current ? Array.from(extractPlainText(current).replace(/\s/g, '')).length : undefined),
    [current],
  );
  const pending = characters === undefined || outgoingCount === undefined || incomingCount === undefined;
  const failed = Boolean(currentTargets?.error || incoming?.error);
  if (pending) {
    if (failed) return null;
    return (
      <div aria-hidden="true" className="mb-[22px] flex min-h-5 items-center gap-3">
        <Skeleton className="h-3.5 w-14 rounded-full bg-kb-subtle" />
      </div>
    );
  }
  return (
    <nav
      aria-label="页面引用关系"
      className="mb-[22px] flex min-h-5 flex-wrap items-center gap-3 text-xs leading-normal text-kb-fg-muted kb-content-enter"
    >
      <span className="tabular-nums">{characters.toLocaleString('zh-CN')} 字</span>
      {outgoingCount > 0 && (
        <button
          type="button"
          className="cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-0.5 font-[inherit] text-[inherit] tabular-nums text-kb-primary transition-colors duration-(--kb-dur-fast) hover:bg-kb-tint hover:text-kb-tint-fg focus-visible:outline-kb-primary pointer-coarse:min-h-11"
          onClick={() => onOpen('References')}
        >
          {outgoingCount} 个引用
        </button>
      )}
      {incomingCount > 0 && (
        <button
          type="button"
          className="cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-0.5 font-[inherit] text-[inherit] tabular-nums text-kb-primary transition-colors duration-(--kb-dur-fast) hover:bg-kb-tint hover:text-kb-tint-fg focus-visible:outline-kb-primary pointer-coarse:min-h-11"
          onClick={() => onOpen('Backlinks')}
        >
          {incomingCount} 个反向链接
        </button>
      )}
    </nav>
  );
}
