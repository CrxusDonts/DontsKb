import type { EditorDocument } from '@dontskb/editor';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { outgoingReferences, type ReferenceTargets } from './document-references';
import { ReferenceList } from './reference-list';

export function ReferencesPanel({
  documentId,
  content,
  targets,
  onOpenDocument,
}: {
  documentId?: string | undefined;
  content?: EditorDocument | undefined;
  targets?: ReferenceTargets | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
}) {
  if (!documentId) return <p className="py-6 text-sm text-muted">选择页面后可查看引用。</p>;
  if (!content || !targets || targets.isPending)
    return (
      <p role="status" className="py-6 text-sm text-muted">
        正在加载引用…
      </p>
    );
  if (targets.error)
    return (
      <div role="alert" className="py-6 text-sm text-danger">
        <p>无法加载引用。</p>
        <Button onClick={targets.retry}>重试</Button>
      </div>
    );
  const pages = outgoingReferences(documentId, content, targets.items, getPlatform().apiOrigin);
  if (pages.length === 0)
    return (
      <div className="py-6 text-sm leading-7 text-muted">
        <p className="m-0">此页还没有引用其他页面。</p>
        <p className="mt-2 text-xs">输入 [[ 选择页面，或插入本站页面链接。</p>
      </div>
    );
  return <ReferenceList pages={pages} label="引用" onOpenDocument={onOpenDocument} />;
}
