import { ArrowSquareOutIcon } from '@phosphor-icons/react';

import { Button } from '../../ui/button';
import type { BacklinksState } from './use-backlinks';

interface BacklinksPanelProps {
  backlinks: BacklinksState;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
}

export function BacklinksPanel({ backlinks, onOpenDocument }: BacklinksPanelProps) {
  if (backlinks.isPending) {
    return (
      <p className="backlinks-status m-0 py-6 text-sm leading-7 text-muted" role="status">
        正在加载反向链接…
      </p>
    );
  }
  if (backlinks.error !== null) {
    return (
      <div
        className="backlinks-error my-3 rounded-xl border border-subtle bg-surface p-4 text-sm leading-6 text-danger [&>p]:mt-0 [&>p]:mb-3"
        role="alert"
      >
        <p>无法加载反向链接。</p>
        <Button type="button" onClick={backlinks.retry}>
          重试
        </Button>
      </div>
    );
  }
  if (backlinks.items.length === 0) {
    return <p className="backlinks-empty m-0 py-6 text-sm leading-7 text-muted">暂无反向链接。</p>;
  }

  return (
    <ul
      className="backlinks-list m-0 grid list-none gap-0 p-0 [&>li]:min-w-0 [&>li]:border-b [&>li]:border-subtle [&>li:last-child]:border-b-0"
      aria-label="反向链接"
    >
      {backlinks.items.map(backlink => (
        <li key={`${backlink.sourceDocumentId}:${backlink.sourceBlockId}:${backlink.targetBlockId ?? ''}`}>
          <Button
            type="button"
            className="backlink-item grid min-h-14 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 rounded-md border-0 bg-transparent px-2 py-3 text-left font-normal hover:bg-hover [&>svg]:col-start-2 [&>svg]:row-span-2 [&>svg]:row-start-1 [&>svg]:self-center [&>svg]:text-muted"
            aria-label={backlink.sourceTitle}
            onClick={() => onOpenDocument?.(backlink.sourceDocumentId, backlink.sourceBlockId)}
          >
            <span className="backlink-title col-start-1 break-words text-sm font-medium leading-6 text-foreground">
              {backlink.sourceTitle}
            </span>
            <span className="backlink-snippet col-start-1 truncate text-xs leading-5 text-muted">
              来自块 {backlink.sourceBlockId}
            </span>
            <ArrowSquareOutIcon aria-hidden="true" size={15} />
          </Button>
        </li>
      ))}
    </ul>
  );
}
