import { Button } from '@dontskb/ui/kit/button';
import { Link as LinkIcon } from 'lucide-react';
import { EmptyState } from '../../../ui/empty-state';
import { LoadingPlaceholder } from '../../../ui/loading-placeholder';
import { groupBacklinks } from './document-references';
import { ReferenceList } from './reference-list';
import type { BacklinksState } from './use-backlinks';

interface BacklinksPanelProps {
  backlinks: BacklinksState;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
}

export function BacklinksPanel({ backlinks, onOpenDocument }: BacklinksPanelProps) {
  if (backlinks.isPending) {
    return <LoadingPlaceholder compact label="正在加载反向链接…" />;
  }
  if (backlinks.error !== null) {
    return (
      <div
        className="backlinks-error my-3 rounded-kb-tile border-[0.5px] border-kb-danger/25 bg-kb-danger-tint p-4 text-sm leading-6 text-kb-danger [&>p]:mt-0 [&>p]:mb-3"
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
    return <EmptyState icon={<LinkIcon size={24} />}>还没有其他页面引用此页。</EmptyState>;
  }

  return <ReferenceList pages={groupBacklinks(backlinks.items)} label="反向链接" onOpenDocument={onOpenDocument} />;
}
