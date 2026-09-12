import { ArrowSquareOutIcon } from '@phosphor-icons/react';

import type { BacklinksState } from './use-backlinks';

interface BacklinksPanelProps {
  backlinks: BacklinksState;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
}

export function BacklinksPanel({ backlinks, onOpenDocument }: BacklinksPanelProps) {
  if (backlinks.isPending) {
    return (
      <p className="backlinks-status" role="status">
        正在加载反向链接…
      </p>
    );
  }
  if (backlinks.error !== null) {
    return (
      <div className="backlinks-error" role="alert">
        <p>无法加载反向链接。</p>
        <button type="button" onClick={backlinks.retry}>
          重试
        </button>
      </div>
    );
  }
  if (backlinks.items.length === 0) {
    return <p className="backlinks-empty">暂无反向链接。</p>;
  }

  return (
    <ul className="backlinks-list" aria-label="反向链接">
      {backlinks.items.map(backlink => (
        <li key={`${backlink.sourceDocumentId}:${backlink.sourceBlockId}:${backlink.targetBlockId ?? ''}`}>
          <button
            type="button"
            className="backlink-item"
            aria-label={backlink.sourceTitle}
            onClick={() => onOpenDocument?.(backlink.sourceDocumentId, backlink.sourceBlockId)}
          >
            <span className="backlink-title">{backlink.sourceTitle}</span>
            <span className="backlink-snippet">来自块 {backlink.sourceBlockId}</span>
            <ArrowSquareOutIcon aria-hidden="true" size={15} />
          </button>
        </li>
      ))}
    </ul>
  );
}
