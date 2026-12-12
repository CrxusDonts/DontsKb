import type { EditorDocument } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { Link as LinkIcon } from 'lucide-react';
import { getPlatform } from '../../../platform/runtime';
import { EmptyState } from '../../../ui/empty-state';
import { LoadingPlaceholder } from '../../../ui/loading-placeholder';
import type { DocumentTreeState } from '../use-document-tree';
import { outgoingReferences } from './document-references';
import { ReferenceList } from './reference-list';

export function ReferencesPanel({
  documentId,
  content,
  targets,
  onOpenDocument,
}: {
  documentId?: string | undefined;
  content?: EditorDocument | undefined;
  targets?: DocumentTreeState | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
}) {
  if (!documentId) return <EmptyState icon={<LinkIcon size={24} />}>选择页面后查看它关联的内容。</EmptyState>;
  if (!content || !targets || targets.isPending) return <LoadingPlaceholder compact label="正在加载引用…" />;
  if (targets.error)
    return (
      <div role="alert" className="py-6 text-sm text-kb-danger">
        <p>无法加载引用。</p>
        <Button onClick={targets.retry}>重试</Button>
      </div>
    );
  const pages = outgoingReferences(documentId, content, targets.items, getPlatform().apiOrigin);
  if (pages.length === 0) return <EmptyState icon={<LinkIcon size={24} />}>此页还没有引用其他页面。</EmptyState>;
  return <ReferenceList pages={pages} label="引用" onOpenDocument={onOpenDocument} />;
}
