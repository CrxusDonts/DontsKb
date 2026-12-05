import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { DisclosureBody } from '@dontskb/ui/kit/disclosure-body';
import { BookmarkIcon, ChevronDownIcon, EyeIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useReviewHost } from '../approval/review-host';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { WorkRefSummary } from '../runtime/task-stream';
import { articleReceipt } from './document-receipt';
import { ProposalViewer } from './proposal-controller';

type Proposal = BackendComponents['schemas']['AgentProposal'];

const NOOP = () => {};

export type TaskProposalSegment =
  | { kind: 'single'; proposal: Proposal }
  | { kind: 'checkpoint-group'; proposals: Proposal[] };

export function isAutoAppliedEditCheckpoint(proposal: Proposal): boolean {
  return (
    proposal.kind === 'document_edit' &&
    proposal.status === 'applied' &&
    Boolean(proposal.autoApproved) &&
    proposal.baseRevision >= 1 &&
    Boolean(articleReceipt(proposal))
  );
}

/**
 * Group contiguous auto-applied document edit checkpoints into a single collapsible group when run.length >= 2.
 * Single auto-edits stay as 'single' so they keep rendering the existing #115 single-line Checkpoint.
 */
export function groupTaskProposals(proposals: readonly Proposal[]): TaskProposalSegment[] {
  const segments: TaskProposalSegment[] = [];
  let run: Proposal[] = [];

  const flush = () => {
    if (run.length === 1) {
      segments.push({ kind: 'single', proposal: run[0]! });
    } else if (run.length >= 2) {
      segments.push({ kind: 'checkpoint-group', proposals: run });
    }
    run = [];
  };

  for (const proposal of proposals) {
    if (isAutoAppliedEditCheckpoint(proposal)) {
      run.push(proposal);
    } else {
      flush();
      segments.push({ kind: 'single', proposal });
    }
  }
  flush();
  return segments;
}

/**
 * Synchronously resolve an auto-edit checkpoint's article title from snapshot.references
 * (exact revision match first, then latest matching documentId ref), avoiding eager getProposalDetail fan-out.
 */
export function resolveCheckpointArticleTitle(
  proposal: Proposal,
  references?: readonly WorkRefSummary[] | undefined,
): string | undefined {
  if (!references?.length) return undefined;
  const docId = proposal.receipt?.targetId ?? proposal.targetId;
  if (!docId) return undefined;
  const targetRevision = proposal.receipt?.revision;

  let exactMatch: WorkRefSummary | undefined;
  let latestDocMatch: WorkRefSummary | undefined;
  let latestRevision = -1;

  for (const summary of references) {
    if (summary.ref.refType !== 'document' || summary.ref.documentId !== docId) continue;
    const title = summary.title?.trim();
    if (!title) continue;
    if (targetRevision != null && summary.ref.revision === targetRevision) {
      exactMatch = summary;
      break;
    }
    if (summary.ref.revision >= latestRevision) {
      latestRevision = summary.ref.revision;
      latestDocMatch = summary;
    }
  }

  return exactMatch?.title?.trim() || latestDocMatch?.title?.trim() || undefined;
}

function formatCheckpointTime(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return undefined;
  return new Date(parsed).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

export interface CheckpointGroupProps {
  proposals: readonly Proposal[];
  references?: readonly WorkRefSummary[] | undefined;
  api: PersonalAgentApi;
  scope: string;
  refresh: () => void;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  workflow?: BackendComponents['schemas']['AgentTask']['workflow'];
  onAdjust?: ((text: string) => void) | undefined;
  focusedProposalId?: string | undefined;
}

export function CheckpointGroup({
  proposals,
  references,
  api,
  scope,
  refresh,
  beforeConfirm,
  workflow,
  onAdjust,
  focusedProposalId,
}: CheckpointGroupProps) {
  const reviewHost = useReviewHost();
  const [expanded, setExpanded] = useState(false);
  const [localReviewId, setLocalReviewId] = useState<string | null>(null);
  const [restoredIds, setRestoredIds] = useState<ReadonlySet<string>>(() => new Set());
  const inspectLatestRef = useRef<HTMLButtonElement>(null);

  const containsFocused = Boolean(focusedProposalId && proposals.some(item => item.id === focusedProposalId));
  useEffect(() => {
    if (containsFocused) setExpanded(true);
  }, [containsFocused]);

  const resolvedTitles = useMemo(() => {
    const map = new Map<string, string | undefined>();
    for (const proposal of proposals) {
      map.set(proposal.id, resolveCheckpointArticleTitle(proposal, references));
    }
    return map;
  }, [proposals, references]);

  const { uniqueDocCount, singleDocTitle, latestProposal, timeRange, latestIndexByDoc } = useMemo(() => {
    const docIds = new Set<string>();
    const lastIndex = new Map<string, number>();
    let firstTitle: string | undefined;

    for (let i = 0; i < proposals.length; i++) {
      const p = proposals[i]!;
      const docId = p.receipt?.targetId ?? p.targetId;
      docIds.add(docId);
      lastIndex.set(docId, i);
      if (!firstTitle) {
        firstTitle = resolvedTitles.get(p.id) || p.summary;
      }
    }

    const times = proposals.map(p => formatCheckpointTime(p.updatedAt)).filter((t): t is string => Boolean(t));
    const firstTime = times[0];
    const lastTime = times.at(-1);
    const range = firstTime && lastTime ? (firstTime === lastTime ? firstTime : `${firstTime}–${lastTime}`) : firstTime;

    return {
      uniqueDocCount: docIds.size,
      singleDocTitle: firstTitle || '文章',
      latestProposal: proposals.at(-1)!,
      timeRange: range,
      latestIndexByDoc: lastIndex,
    };
  }, [proposals, resolvedTitles]);

  const summaryLabel =
    uniqueDocCount <= 1
      ? `已自动编辑《${singleDocTitle}》· ${proposals.length} 处修订`
      : `已自动编辑 ${uniqueDocCount} 篇文章 · 共 ${proposals.length} 处修订`;

  const handleInspectProposal = (proposalId: string, trigger?: HTMLElement) => {
    if (reviewHost) {
      reviewHost.open(proposalId, trigger);
    } else {
      setLocalReviewId(proposalId);
    }
  };

  const handleRestored = (proposalId: string) => {
    setRestoredIds(prev => (prev.has(proposalId) ? prev : new Set([...prev, proposalId])));
  };

  const handleRestoreError = () => {
    setExpanded(true);
  };

  return (
    <div data-slot="checkpoint-group" className="cuelark-agent my-2.5 grid min-w-0 max-w-[580px] grid-cols-1 gap-1">
      <div
        data-slot="checkpoint-group-header"
        role="separator"
        className="flex min-w-0 max-w-full items-center gap-3 text-xs text-kb-ink-2"
      >
        <span aria-hidden="true" className="h-[0.5px] flex-1 bg-kb-hairline" />
        <span
          data-slot="checkpoint-group-pill"
          className="kb-glass-chrome inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5 rounded-kb-tile py-1 ps-3 pe-2 sm:flex-nowrap sm:rounded-full"
        >
          <BookmarkIcon aria-hidden="true" className="size-3 shrink-0 text-kb-amber" />
          <span title={summaryLabel} className="min-w-0 truncate font-medium text-kb-ink">
            {summaryLabel}
          </span>
          {timeRange ? <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-2">{timeRange}</span> : null}
          <button
            ref={inspectLatestRef}
            type="button"
            onClick={() => handleInspectProposal(latestProposal.id, inspectLatestRef.current ?? undefined)}
            className="relative ms-1 inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 font-medium text-kb-ink-2 outline-none transition-colors after:absolute after:-inset-y-2 after:inset-x-0 hover:bg-kb-well hover:text-kb-ink focus-visible:ring-[3px] focus-visible:ring-kb-ring"
          >
            <EyeIcon aria-hidden="true" className="size-3" />
            查看变更
          </button>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(value => !value)}
            className="relative ms-0.5 inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 font-medium text-kb-ink outline-none transition-colors after:absolute after:-inset-y-2 after:inset-x-0 hover:bg-kb-well focus-visible:ring-[3px] focus-visible:ring-kb-ring"
          >
            <span>{expanded ? '收起' : '展开明细'}</span>
            <ChevronDownIcon
              aria-hidden="true"
              className={cn(
                'size-3 shrink-0 text-kb-ink-2 transition-transform duration-(--kb-dur-fast)',
                expanded && 'rotate-180',
              )}
            />
          </button>
        </span>
        <span aria-hidden="true" className="h-[0.5px] flex-1 bg-kb-hairline" />
      </div>

      <DisclosureBody open={expanded}>
        <div
          role="region"
          aria-label="自动编辑明细"
          className="kb-glass-panel mt-1 min-w-0 max-w-full overflow-hidden rounded-kb-tile divide-y-[0.5px] divide-kb-hairline"
        >
          {proposals.map((proposal, index) => {
            const docId = proposal.receipt?.targetId ?? proposal.targetId;
            const isOlderSameDocRevision = latestIndexByDoc.get(docId) !== index;
            return (
              <ProposalViewer
                key={proposal.id}
                proposal={proposal}
                presentation="inline"
                variant="checkpoint-group-row"
                renderPortal={false}
                deferDetailFetch
                resolvedTitle={resolvedTitles.get(proposal.id)}
                isOlderSameDocRevision={isOlderSameDocRevision}
                initialRestored={restoredIds.has(proposal.id)}
                onRequestInspect={handleInspectProposal}
                onRestored={handleRestored}
                onRestoreError={handleRestoreError}
                api={api}
                scope={scope}
                close={NOOP}
                refresh={refresh}
                beforeConfirm={beforeConfirm}
                workflow={workflow}
                onAdjust={onAdjust}
              />
            );
          })}
        </div>
      </DisclosureBody>

      {/* Keep ReviewPanel portals mounted outside inert DisclosureBody so collapsed items still open immediately */}
      {proposals.map(proposal => (
        <ProposalViewer
          key={`portal:${proposal.id}`}
          proposal={proposal}
          presentation="inline"
          variant="portal-only"
          deferDetailFetch
          resolvedTitle={resolvedTitles.get(proposal.id)}
          externalOpen={localReviewId === proposal.id}
          onExternalClose={() => setLocalReviewId(null)}
          api={api}
          scope={scope}
          close={NOOP}
          refresh={refresh}
          beforeConfirm={beforeConfirm}
          workflow={workflow}
          onAdjust={onAdjust}
        />
      ))}
    </div>
  );
}
