import { Button } from '../cuelark/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useContentArrival } from '../../../ui/use-content-arrival';
import { hasMaterialCardContent, MaterialCardView } from '../messages/material-viewer';
import { useMaterialPages } from '../messages/use-material-pages';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { WorkspaceMaterialItem } from './workspace-types';

export function InlineMaterialPreview({
  taskId,
  material,
  readMaterial,
}: {
  taskId: string;
  material: WorkspaceMaterialItem;
  readMaterial?: PersonalAgentApi['material'] | undefined;
}) {
  const { visible, content, more, retry } = useMaterialPages(taskId, material.id, readMaterial);
  const card = content?.page.card ?? content?.page.material.card ?? material.card ?? null;
  const text = content?.text ?? '';
  const hasMore = content?.page.nextOffset !== undefined;
  const preview = useContentArrival(content || !readMaterial ? material.id : null);

  return (
    <div
      ref={preview}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-2 rounded-kb-surface bg-kb-surface p-4 shadow-kb-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-kb-line/70 pb-2 text-xs">
        <span className="min-w-0 truncate font-medium text-kb-fg">{material.title}</span>
        <span className="shrink-0 text-kb-fg-faint">冻结版本 v{material.revision}</span>
      </div>
      {readMaterial && visible.kind === 'loading' ? (
        <div role="status" aria-label="正在读取材料" className="space-y-2 py-2">
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-5/6" />
          <Skeleton className="h-3.5 w-2/3" />
          <span className="sr-only">正在读取材料…</span>
        </div>
      ) : readMaterial && visible.kind === 'initial_error' ? (
        <>
          <p role="alert" className="text-xs text-kb-danger">
            无法加载材料内容。
          </p>
          <Button size="sm" variant="ghost" onClick={retry}>
            重试
          </Button>
        </>
      ) : hasMaterialCardContent(card) ? (
        <MaterialCardView card={card} rawText={text} hasMore={hasMore} />
      ) : (
        <pre className="m-0 min-h-32 flex-1 overflow-auto whitespace-pre-wrap break-words font-kb-ui text-xs leading-6 text-kb-fg">
          {text || '暂无可显示的文本摘录。'}
        </pre>
      )}
      {visible.kind === 'more_error' && (
        <p role="alert" className="text-xs text-kb-danger">
          剩余内容未能加载
        </p>
      )}
      {hasMore && (
        <Button
          size="sm"
          variant="ghost"
          loading={visible.kind === 'loading_more'}
          aria-label={visible.kind === 'loading_more' ? '正在加载…' : undefined}
          onClick={() => void more()}
        >
          {visible.kind === 'more_error' ? '重试' : '加载更多内容'}
        </Button>
      )}
    </div>
  );
}
