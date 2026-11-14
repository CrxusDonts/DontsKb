import { extractPlainText, type EditorDocument } from '@dontskb/editor';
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
  if (characters === undefined || outgoingCount === undefined || incomingCount === undefined) return null;
  return (
    <nav
      aria-label="页面引用关系"
      className="mb-[22px] flex flex-wrap items-center gap-3.5 text-xs leading-normal text-kb-fg-muted"
    >
      <span>{characters.toLocaleString('zh-CN')} 字</span>
      {outgoingCount > 0 && (
        <button
          type="button"
          className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-[inherit] text-kb-primary hover:underline focus-visible:outline-kb-primary pointer-coarse:min-h-11"
          onClick={() => onOpen('References')}
        >
          {outgoingCount} 个引用
        </button>
      )}
      {incomingCount > 0 && (
        <button
          type="button"
          className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-[inherit] text-kb-primary hover:underline focus-visible:outline-kb-primary pointer-coarse:min-h-11"
          onClick={() => onOpen('Backlinks')}
        >
          {incomingCount} 个反向链接
        </button>
      )}
    </nav>
  );
}
