import { cn } from '@dontskb/ui/kit/cn';
import { FileText, Inbox, Layers, Paperclip } from 'lucide-react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { AgentInternalLink } from '../navigation';
import type { PersonalTask, WorkRef } from '../runtime/task-stream';

export function TaskMessageAttachments({
  task,
  sourceRef,
  sourceRefLabel,
  onOpenWorkRef,
}: {
  task: PersonalTask;
  sourceRef: NonNullable<PersonalTask['sourceRef']> | null;
  sourceRefLabel: string | null;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
}) {
  if (!sourceRef && (task.inputAssets?.length ?? 0) === 0) return null;

  return (
    <div aria-label="消息关联材料" className="flex max-w-[80%] flex-wrap justify-end gap-1">
      {sourceRef && sourceRefLabel && (
        <button
          type="button"
          data-slot="source-ref-badge"
          onClick={() => onOpenWorkRef?.(sourceRef.ref)}
          className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border-0 bg-kb-well px-2.5 py-0.5 text-[11.5px] font-medium text-kb-ink-2 transition-colors hover:bg-kb-well/80 hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
        >
          <Layers aria-hidden className="size-3 shrink-0" />
          <span className="min-w-0 truncate">{sourceRefLabel}</span>
          {task.reworkOfTaskId && (
            <span className="kb-glass-chrome shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium text-kb-ink-2">
              返工
            </span>
          )}
        </button>
      )}
      {(task.inputAssets ?? []).map(asset => (
        <span
          key={`input:${asset.assetId}`}
          className="inline-flex max-w-full items-center gap-1 rounded-full bg-kb-well/85 px-2.5 py-0.5 text-[11.5px] text-kb-ink-2"
        >
          <Paperclip aria-hidden className="size-3 shrink-0" />
          <span className="min-w-0 max-w-44 truncate">{asset.fileName}</span>
          <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-3">{formatAssetSize(asset.size)}</span>
        </span>
      ))}
    </div>
  );
}

export function TaskMessageDeliveryLinks({
  deliveries,
  onOpenWorkRef,
}: {
  deliveries: NonNullable<PersonalTask['deliveries']>;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
}) {
  if (deliveries.length === 0) return null;

  return (
    <section aria-label="已交付对象" className="flex w-full min-w-0 max-w-[580px] flex-wrap gap-1.5">
      {deliveries.map(item => {
        const ref = item.ref!;
        const isDraft = item.status === 'draft';
        const Icon = ref.refType === 'capture' ? Inbox : FileText;
        const href =
          ref.refType === 'document'
            ? `/documents/${encodeURIComponent(ref.documentId)}`
            : ref.refType === 'capture'
              ? `/captures/${encodeURIComponent(ref.captureId)}`
              : undefined;
        const pill = (
          <>
            <Icon aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
            <span className="min-w-0 truncate font-medium text-kb-ink">{item.label}</span>
            <span
              className={cn(
                'shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium',
                isDraft ? 'bg-kb-warning-tint text-kb-warning' : 'bg-kb-accent-soft text-kb-accent-fg',
              )}
            >
              {isDraft ? '草稿' : '已交付'}
            </span>
          </>
        );
        return onOpenWorkRef ? (
          <button
            key={item.deliveryId}
            type="button"
            data-slot="delivery-ref-card"
            onClick={() => onOpenWorkRef(ref)}
            className="kb-glass-panel inline-flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-[14px] px-3.5 py-2 text-xs transition-all hover:bg-kb-well/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
          >
            {pill}
          </button>
        ) : (
          <AgentInternalLink
            key={item.deliveryId}
            data-slot="delivery-ref-card"
            href={href}
            className="kb-glass-panel inline-flex min-w-0 max-w-full items-center gap-2 rounded-[14px] px-3.5 py-2 text-xs no-underline transition-all hover:bg-kb-well/60"
          >
            {pill}
          </AgentInternalLink>
        );
      })}
    </section>
  );
}
