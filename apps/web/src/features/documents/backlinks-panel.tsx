import { Button } from '../../ui/button';
import { groupBacklinks } from './document-references';
import { ReferenceList } from './reference-list';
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
    return <p className="backlinks-empty m-0 py-6 text-sm leading-7 text-muted">还没有其他页面引用此页。</p>;
  }

  return <ReferenceList pages={groupBacklinks(backlinks.items)} label="反向链接" onOpenDocument={onOpenDocument} />;
}
