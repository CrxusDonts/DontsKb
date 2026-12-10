import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { File, FileCode, FileText, Globe, Image, Inbox, Table } from 'lucide-react';
import { createContext, isValidElement, type ReactNode, useContext } from 'react';
import { AgentInternalLink } from '../navigation';
import type { WorkRef, WorkRefSummary } from '../runtime/task-stream';
import { detectPreviewKind, type PreviewKind } from '../workspace/previewers/file-loader';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';

type WorkspaceOutput = BackendComponents['schemas']['AgentWorkspaceOutput'];
type DeliveryItem = BackendComponents['schemas']['AgentDeliveryItem'];

export const WORK_REF_PREFIX = 'dontskb-ref:';

export type ParsedInlineWorkRef =
  | { kind: 'output'; taskId: string; outputId: string }
  | { kind: 'document'; documentId: string }
  | { kind: 'capture'; captureId: string };

const OUTPUT_REF_RE = /^dontskb-ref:output:([^\s/]+)\/([^\s/]+)$/;
const DOC_REF_RE = /^dontskb-ref:doc:([^\s/]+)$/;
const CAPTURE_REF_RE = /^dontskb-ref:capture:([^\s/]+)$/;

function isSafeSegment(segment: string): boolean {
  return segment.length > 0 && segment !== '.' && segment !== '..';
}

export function isWorkRefUrl(href: string | undefined): boolean {
  return Boolean(href && href.toLowerCase().startsWith(WORK_REF_PREFIX));
}

export function parseInlineWorkRef(href: string | undefined): ParsedInlineWorkRef | null {
  if (!href || !href.startsWith(WORK_REF_PREFIX)) return null;

  const outputMatch = OUTPUT_REF_RE.exec(href);
  if (outputMatch) {
    const taskId = outputMatch[1]!;
    const outputId = outputMatch[2]!;
    if (!isSafeSegment(taskId) || !isSafeSegment(outputId)) return null;
    return { kind: 'output', taskId, outputId };
  }

  const docMatch = DOC_REF_RE.exec(href);
  if (docMatch) {
    const documentId = docMatch[1]!;
    if (!isSafeSegment(documentId)) return null;
    return { kind: 'document', documentId };
  }

  const captureMatch = CAPTURE_REF_RE.exec(href);
  if (captureMatch) {
    const captureId = captureMatch[1]!;
    if (!isSafeSegment(captureId)) return null;
    return { kind: 'capture', captureId };
  }

  return null;
}

export function artifactIconForKind(kind: PreviewKind) {
  switch (kind) {
    case 'html':
      return Globe;
    case 'image':
    case 'svg':
      return Image;
    case 'csv':
      return Table;
    case 'code':
      return FileCode;
    case 'markdown':
      return FileText;
    default:
      return File;
  }
}

export interface InlineWorkRefContextValue {
  taskId?: string | undefined;
  outputs?: readonly WorkspaceOutput[] | undefined;
  deliveries?: readonly DeliveryItem[] | undefined;
  references?: readonly WorkRefSummary[] | undefined;
  activeOutput?: WorkspaceOutputSelection | null | undefined;
  onOpenWorkspaceOutput?: ((selection: WorkspaceOutputSelection) => void) | undefined;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
}

export const WorkRefContext = createContext<InlineWorkRefContextValue | null>(null);

function extractPlainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractPlainText(node.props.children);
  return '';
}

function resolveOutputMeta(
  context: InlineWorkRefContextValue | null,
  taskId: string,
  outputId: string,
): {
  selection: WorkspaceOutputSelection;
  fileName?: string | undefined;
  contentType?: string | undefined;
  relativePath?: string | undefined;
} {
  if (context?.taskId === taskId && context.outputs?.length) {
    const matched = context.outputs.find(item => item.id === outputId);
    if (matched) {
      return {
        selection: {
          kind: 'output',
          taskId,
          id: outputId,
          version: matched.version,
          sha256: matched.sha256,
        },
        fileName: matched.fileName,
        contentType: matched.contentType,
        relativePath: matched.relativePath,
      };
    }
  }

  const deliveryMatches = (context?.deliveries ?? []).filter(
    item =>
      item.kind === 'output' &&
      item.ref?.refType === 'output' &&
      item.ref.sourceTaskId === taskId &&
      item.ref.outputId === outputId,
  );
  if (deliveryMatches.length > 0) {
    const best =
      deliveryMatches.find(item => item.status === 'delivered') ??
      [...deliveryMatches].sort((a, b) => {
        const av = a.ref?.refType === 'output' ? a.ref.version : 0;
        const bv = b.ref?.refType === 'output' ? b.ref.version : 0;
        return bv - av;
      })[0];
    if (best?.ref?.refType === 'output') {
      return {
        selection: {
          kind: 'output',
          taskId,
          id: outputId,
          version: best.ref.version,
          sha256: best.ref.sha256,
        },
        relativePath: best.ref.relativePath ?? undefined,
      };
    }
  }

  const refMatches = (context?.references ?? []).filter(
    item => item.ref.refType === 'output' && item.ref.sourceTaskId === taskId && item.ref.outputId === outputId,
  );
  if (refMatches.length > 0) {
    const best = [...refMatches].sort((a, b) => {
      const av = a.ref.refType === 'output' ? a.ref.version : 0;
      const bv = b.ref.refType === 'output' ? b.ref.version : 0;
      return bv - av;
    })[0];
    if (best?.ref.refType === 'output') {
      return {
        selection: {
          kind: 'output',
          taskId,
          id: outputId,
          version: best.ref.version,
          sha256: best.ref.sha256,
        },
        fileName: best.title || undefined,
        relativePath: best.ref.relativePath ?? undefined,
      };
    }
  }

  return {
    selection: { kind: 'output', taskId, id: outputId, version: 0 },
  };
}

function resolveRevision(
  references: readonly WorkRefSummary[] | undefined,
  kind: 'document' | 'capture',
  id: string,
): number {
  if (!references?.length) return 0;
  for (const summary of references) {
    if (kind === 'document' && summary.ref.refType === 'document' && summary.ref.documentId === id) {
      return summary.ref.revision;
    }
    if (kind === 'capture' && summary.ref.refType === 'capture' && summary.ref.captureId === id) {
      return summary.ref.revision;
    }
  }
  return 0;
}

const chipBaseClass =
  'mx-0.5 inline-flex max-w-full align-baseline items-center gap-1 rounded-[7px] border border-kb-hairline bg-kb-well/80 px-1.5 py-[1px] font-sans text-[0.87em] font-medium leading-[1.35] text-kb-ink! no-underline! transition-colors duration-150 hover:border-kb-ink-3/35 hover:bg-kb-well focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring';

const chipActiveClass =
  'border-kb-amber/45 bg-kb-accent-soft/80 text-kb-accent-fg! hover:border-kb-amber/60 hover:bg-kb-accent-soft';

export function InlineWorkRefChip({ parsed, children }: { parsed: ParsedInlineWorkRef; children: ReactNode }) {
  const context = useContext(WorkRefContext);
  const labelText = extractPlainText(children).trim();

  if (parsed.kind === 'output') {
    const resolved = resolveOutputMeta(context, parsed.taskId, parsed.outputId);
    const previewKind = resolved.fileName
      ? detectPreviewKind(resolved.fileName, resolved.contentType)
      : resolved.relativePath
        ? detectPreviewKind(resolved.relativePath)
        : detectPreviewKind(labelText);
    const Icon = artifactIconForKind(previewKind);
    const active = context?.activeOutput;
    const isActive = Boolean(
      active &&
        active.taskId === parsed.taskId &&
        active.id === parsed.outputId &&
        (resolved.selection.version === 0 || active.version === 0 || active.version === resolved.selection.version) &&
        (!resolved.selection.sha256 || !active.sha256 || active.sha256 === resolved.selection.sha256),
    );
    const canOpen = Boolean(context?.onOpenWorkspaceOutput || context?.onOpenWorkRef);
    const handleClick = () => {
      if (context?.onOpenWorkspaceOutput) {
        context.onOpenWorkspaceOutput(resolved.selection);
      } else if (context?.onOpenWorkRef) {
        context.onOpenWorkRef({
          refType: 'output',
          sourceTaskId: parsed.taskId,
          outputId: parsed.outputId,
          version: resolved.selection.version,
          sha256: resolved.selection.sha256 ?? null,
          relativePath: resolved.relativePath ?? null,
        });
      }
    };

    const inner = (
      <>
        <Icon aria-hidden className={cn('size-3.5 shrink-0', isActive ? 'text-kb-amber' : 'text-kb-ink-2')} />
        <span className="min-w-0 truncate">{children}</span>
      </>
    );

    if (!canOpen) {
      return (
        <span
          data-slot="inline-work-ref"
          data-ref-kind="output"
          data-active={isActive ? 'true' : undefined}
          title={resolved.relativePath}
          className={cn(chipBaseClass, 'cursor-default', isActive && chipActiveClass)}
        >
          {inner}
        </span>
      );
    }

    return (
      <button
        type="button"
        data-slot="inline-work-ref"
        data-ref-kind="output"
        data-active={isActive ? 'true' : undefined}
        aria-pressed={isActive}
        title={resolved.relativePath}
        onClick={handleClick}
        className={cn(chipBaseClass, 'cursor-pointer', isActive && chipActiveClass)}
      >
        {inner}
      </button>
    );
  }

  if (parsed.kind === 'document') {
    const revision = resolveRevision(context?.references, 'document', parsed.documentId);
    const inner = (
      <>
        <FileText aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
        <span className="min-w-0 truncate">{children}</span>
      </>
    );

    if (context?.onOpenWorkRef) {
      return (
        <button
          type="button"
          data-slot="inline-work-ref"
          data-ref-kind="document"
          onClick={() => context.onOpenWorkRef!({ refType: 'document', documentId: parsed.documentId, revision })}
          className={cn(chipBaseClass, 'cursor-pointer')}
        >
          {inner}
        </button>
      );
    }

    return (
      <AgentInternalLink
        data-slot="inline-work-ref"
        data-ref-kind="document"
        href={`/documents/${encodeURIComponent(parsed.documentId)}`}
        className={chipBaseClass}
      >
        {inner}
      </AgentInternalLink>
    );
  }

  const revision = resolveRevision(context?.references, 'capture', parsed.captureId);
  const inner = (
    <>
      <Inbox aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
      <span className="min-w-0 truncate">{children}</span>
    </>
  );

  if (context?.onOpenWorkRef) {
    return (
      <button
        type="button"
        data-slot="inline-work-ref"
        data-ref-kind="capture"
        onClick={() => context.onOpenWorkRef!({ refType: 'capture', captureId: parsed.captureId, revision })}
        className={cn(chipBaseClass, 'cursor-pointer')}
      >
        {inner}
      </button>
    );
  }

  return (
    <AgentInternalLink
      data-slot="inline-work-ref"
      data-ref-kind="capture"
      href={`/captures/${encodeURIComponent(parsed.captureId)}`}
      className={chipBaseClass}
    >
      {inner}
    </AgentInternalLink>
  );
}
