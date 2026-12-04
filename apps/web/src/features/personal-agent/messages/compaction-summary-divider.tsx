import { ChevronDown, Minimize2 } from 'lucide-react';
import { memo, useState } from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import type { ConversationMessage } from '../runtime/task-stream';
import { InterimMarkdown } from './message-history';

export const CompactionSummaryDivider = memo(function CompactionSummaryDivider({
  message,
}: {
  message: ConversationMessage;
}) {
  const [open, setOpen] = useState(false);
  const turns = message.compactionMeta?.compactedTurns;
  const instruction = message.compactionMeta?.instruction?.trim() || null;
  const label = typeof turns === 'number' && turns > 0 ? `已压缩较早上下文（涵盖 ${turns} 轮）` : '已压缩较早上下文';

  return (
    <section
      aria-label="上下文压缩摘要"
      data-standalone-message={message.id}
      data-message-kind={message.kind}
      data-slot="compaction-summary-divider"
      className="my-5 w-full min-w-0"
    >
      <Collapsible open={open} onOpenChange={setOpen} className="group/compaction-divider w-full">
        <div className="flex w-full items-center gap-3">
          <span aria-hidden="true" className="h-px flex-1 bg-kb-line/80" />
          <CollapsibleTrigger
            type="button"
            data-slot="compaction-summary-trigger"
            className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-kb-line/75 bg-kb-surface/80 px-3 py-1 text-xs text-kb-fg-muted shadow-kb-card outline-none transition-colors hover:bg-kb-subtle/80 hover:text-kb-fg focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-10"
          >
            <Minimize2 aria-hidden="true" className="size-3! shrink-0 text-kb-fg-faint" />
            <span className="truncate">{label}</span>
            <span aria-hidden="true" className="text-kb-fg-faint">
              ·
            </span>
            <span className="shrink-0 font-medium text-kb-fg-muted">{open ? '收起摘要' : '查看摘要'}</span>
            <ChevronDown
              aria-hidden="true"
              className="size-3.5! shrink-0 text-kb-fg-faint transition-transform duration-200 group-data-[state=open]/compaction-divider:rotate-180"
            />
          </CollapsibleTrigger>
          <span aria-hidden="true" className="h-px flex-1 bg-kb-line/80" />
        </div>
        <CollapsibleContent>
          <div
            data-slot="compaction-summary-body"
            className="mt-3 rounded-kb-card border border-kb-line/75 bg-kb-surface/75 px-4 py-3 text-xs shadow-kb-card"
          >
            {instruction && (
              <p className="m-0 mb-2.5 border-b border-kb-line/60 pb-2 text-xs text-kb-fg-muted">
                <span className="font-medium text-kb-fg">保留重点：</span>
                <span>{instruction}</span>
              </p>
            )}
            <InterimMarkdown text={message.content} />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
});
