import { extractPlainText, type EditorDocument } from '@dontskb/editor';
import { ClockIcon } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { useWorkspaceLiveContent } from '../workspace/workspace-live-content';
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
  const count = (value: number | undefined, failed: boolean) => value ?? (failed ? '!' : '…');
  return (
    <nav aria-label="页面引用关系" className="document-paper-meta flex flex-wrap items-center gap-1 text-xs text-muted">
      {characters === undefined ? null : (
        <>
          <span className="document-reading-stat">
            <ClockIcon size={14} aria-hidden="true" />
            {characters.toLocaleString('zh-CN')} 字<span aria-hidden="true">·</span>约{' '}
            {Math.max(1, Math.ceil(characters / 400))} 分钟阅读
          </span>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
        </>
      )}
      <Button
        variant="ghost"
        type="button"
        className="min-h-11 gap-2 px-2 text-xs font-normal text-muted"
        onClick={() => onOpen('References')}
      >
        引用 <span className="tabular-nums">{count(outgoingCount, !!currentTargets?.error)}</span>
      </Button>
      <span aria-hidden="true" className="text-border">
        ·
      </span>
      <Button
        variant="ghost"
        type="button"
        className="min-h-11 gap-2 px-2 text-xs font-normal text-muted"
        onClick={() => onOpen('Backlinks')}
      >
        反向链接 <span className="tabular-nums">{count(incomingCount, !!incoming?.error)}</span>
      </Button>
    </nav>
  );
}
