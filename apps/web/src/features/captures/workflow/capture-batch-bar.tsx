import { isImeComposing } from '../../../ui/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Archive, ArchiveRestore, Combine, Link2, ListChecks, ListPlus, Sparkles, X } from 'lucide-react';
import type { ReactNode } from 'react';

export const MAX_AGENT_BATCH_CAPTURES = 5;

export function CaptureBatchBar({
  count,
  archived,
  frozen,
  append,
  onAgent,
  onMode,
  onBatch,
  onSelectLoaded,
  onClear,
}: {
  count: number;
  archived: boolean;
  frozen: boolean;
  append: boolean;
  onAgent?: (() => void) | undefined;
  onMode: (mode: 'merge' | 'append' | 'link') => void;
  onBatch: (action: 'archive' | 'restore') => void;
  onSelectLoaded: () => void;
  onClear: () => void;
}) {
  if (!count) return null;
  const agentOverLimit = count > MAX_AGENT_BATCH_CAPTURES;
  const action = (
    label: string,
    icon: ReactNode,
    onClick: () => void,
    primary = false,
    extraDisabled = false,
    tooltipText?: string,
  ) => (
    <Tooltip content={tooltipText ?? label}>
      <Button
        size="sm"
        aria-label={label}
        disabled={frozen || extraDisabled}
        onClick={onClick}
        className={
          primary
            ? 'capture-batch-primary rounded-full bg-[#7cc4a0] px-3 py-1 text-xs text-[#10251b] hover:bg-[#92d1b1] max-md:h-11 max-md:w-11 max-md:px-0'
            : 'rounded-full bg-white/12 px-3 py-1 text-xs text-inherit hover:bg-white/20 max-md:h-11 max-md:w-11 max-md:px-0'
        }
      >
        <span className="md:hidden">{icon}</span>
        <span className="inline-flex items-center gap-1 max-md:hidden">
          {primary ? icon : null}
          {label}
        </span>
      </Button>
    </Tooltip>
  );
  return (
    <TooltipProvider>
      <div
        className="capture-batch-bar animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)] motion-reduce:animate-none [[data-theme=dark]_&]:bg-kb-subtle [[data-theme=dark]_&]:text-kb-fg [[data-theme=dark]_&]:border [[data-theme=dark]_&]:border-solid [[data-theme=dark]_&]:border-kb-control forced-colors:bg-[Canvas] forced-colors:text-[CanvasText] forced-colors:border forced-colors:border-solid forced-colors:border-[CanvasText] forced-colors:[&_button]:bg-[Canvas] forced-colors:[&_button]:text-[CanvasText] forced-colors:[&_button]:border forced-colors:[&_button]:border-solid forced-colors:[&_button]:border-[CanvasText] absolute bottom-4 left-1/2 z-40 flex w-max max-w-[calc(100vw-16px)] -translate-x-1/2 items-center gap-1.5 rounded-full bg-kb-fg py-1.5 pl-4 pr-2 text-kb-surface shadow-[0_12px_30px_rgba(0,0,0,.25)] max-md:flex-wrap max-md:justify-center max-md:gap-1 max-md:rounded-[24px] max-md:px-2"
        role="group"
        aria-label="批量整理操作"
        onKeyDown={event => {
          if (event.key === 'Escape' && !isImeComposing(event) && !frozen) {
            event.preventDefault();
            event.stopPropagation();
            onClear();
          }
        }}
      >
        <span className="whitespace-nowrap text-xs">
          已选 {count} 张{count === 50 ? '（上限）' : ''}
        </span>
        {action('全选已加载', <ListChecks aria-hidden="true" />, onSelectLoaded)}
        {archived ? (
          action('恢复选中', <ArchiveRestore aria-hidden="true" />, () => onBatch('restore'))
        ) : (
          <>
            {onAgent &&
              action(
                '用 Agent 整理',
                <Sparkles size={14} aria-hidden="true" />,
                onAgent,
                true,
                agentOverLimit,
                agentOverLimit
                  ? `Agent 单次最多附带 ${MAX_AGENT_BATCH_CAPTURES} 张卡片，当前已选 ${count} 张`
                  : '用 Agent 综合整理所选卡片',
              )}
            {action('合并成新文章', <Combine aria-hidden="true" />, () => onMode('merge'), !onAgent)}
            {append && action('追加到文章…', <ListPlus aria-hidden="true" />, () => onMode('append'))}
            {action('关联页面', <Link2 aria-hidden="true" />, () => onMode('link'))}
            {action('归档', <Archive aria-hidden="true" />, () => onBatch('archive'))}
          </>
        )}
        <Tooltip content="取消选择">
          <Button
            size="sm"
            className="h-8 w-8 rounded-full bg-transparent p-0 text-inherit hover:bg-white/12 max-md:h-11 max-md:w-11"
            aria-label="取消选择"
            disabled={frozen}
            onClick={onClear}
          >
            <X aria-hidden="true" />
          </Button>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}
