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
      <Collapsible open={open} onOpenChange={setOpen} className="group/compaction-divider w-full min-w-0">
        <div className="flex w-full min-w-0 items-center gap-3">
          <span aria-hidden="true" className="h-[0.5px] flex-1 bg-kb-hairline" />
          <CollapsibleTrigger
            type="button"
            data-slot="compaction-summary-trigger"
            className="kb-glass-chrome inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs text-kb-ink-2 outline-none transition-colors hover:text-kb-ink focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-10"
          >
            <Minimize2 aria-hidden="true" className="size-3! shrink-0 text-kb-ink-3" />
            <span className="min-w-0 truncate">{label}</span>
            <span aria-hidden="true" className="shrink-0 text-kb-ink-3">
              ·
            </span>
            <span className="shrink-0 font-medium text-kb-ink-2">{open ? '收起摘要' : '查看摘要'}</span>
            <ChevronDown
              aria-hidden="true"
              className="size-3.5! shrink-0 text-kb-ink-3 transition-transform duration-200 group-data-[state=open]/compaction-divider:rotate-180"
            />
          </CollapsibleTrigger>
          <span aria-hidden="true" className="h-[0.5px] flex-1 bg-kb-hairline" />
        </div>
        <CollapsibleContent className="min-w-0">
          <div
            data-slot="compaction-summary-body"
            className="kb-glass-panel mt-3 min-w-0 overflow-hidden rounded-kb-tile px-4 py-3.5 text-xs"
          >
            {instruction && (
              <p className="m-0 mb-2.5 break-words [overflow-wrap:anywhere] border-b-[0.5px] border-kb-hairline pb-2 text-xs text-kb-ink-2">
                <span className="font-medium text-kb-ink">保留重点：</span>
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
