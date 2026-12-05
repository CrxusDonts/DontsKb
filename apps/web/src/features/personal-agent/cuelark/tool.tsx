'use client';

import { Spinner } from '@dontskb/ui/kit/spinner';
import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, CircleDashedIcon, WrenchIcon } from 'lucide-react';
import * as React from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { flash, pop } from './motion';
import { cn } from './utils';

type ToolStatus = 'pending' | 'running' | 'success' | 'error';

type ToolProps = Omit<React.ComponentProps<typeof Collapsible>, 'children'> & {
  name: string;
  description?: string | undefined;
  children?: React.ReactNode;
  status?: ToolStatus;
  /** Arguments the agent called the tool with. Objects are pretty-printed. */
  input?: unknown;
  /** What the tool returned (or the error). */
  output?: unknown;
  /** Seconds the call took. */
  duration?: number | undefined;
  icon?: React.ReactNode;
};

const print = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));

/**
 * One tool call, compact by default: the mono tool name, a live status, and timing. Expand
 * for the exact parameters and result. Errors open themselves, so failures are never hidden.
 */
function Tool({
  name,
  description,
  children,
  status = 'success',
  input,
  output,
  duration,
  icon,
  className,
  defaultOpen,
  ...props
}: ToolProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const prev = React.useRef(status);
  React.useLayoutEffect(() => {
    if (prev.current === status) return;
    const was = prev.current;
    prev.current = status;
    if (was === 'running' || was === 'pending') {
      flash(ref.current);
      pop(ref.current?.querySelector('[data-part="status"]') ?? null);
    }
  }, [status]);
  return (
    <Collapsible
      ref={ref}
      data-slot="tool"
      data-status={status}
      defaultOpen={defaultOpen ?? status === 'error'}
      className={cn(
        'group/tool kb-glass-panel min-w-0 max-w-full overflow-hidden rounded-kb-tile text-sm text-kb-ink data-[status=error]:border-kb-danger/40',
        className,
      )}
      {...props}
    >
      <CollapsibleTrigger
        data-slot="tool-trigger"
        aria-label={name}
        aria-description={description}
        title={description ? name + ' · ' + description : name}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left text-kb-ink outline-none hover:bg-kb-hover focus-visible:ring-[3px] focus-visible:ring-kb-ring focus-visible:ring-inset"
      >
        <span className="grid size-6 shrink-0 place-items-center text-kb-ink-2 [&_svg]:size-4">
          {icon ?? <WrenchIcon />}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[0.8125rem]">{name}</span>
        <span className="ms-auto flex shrink-0 items-center gap-2 text-xs text-kb-ink-2">
          {duration != null && status !== 'running' && (
            <span className="font-mono kb-tabular">
              {duration < 0.1 ? Math.round(duration * 1000) + 'ms' : duration.toFixed(1) + 's'}
            </span>
          )}
          <span data-part="status" className="grid">
            <StatusMark status={status} />
          </span>
          <ChevronDownIcon className="size-4 transition-transform duration-200 ease-cue group-data-[state=open]/tool:rotate-180" />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0">
        <div className="grid min-w-0 grid-cols-1 gap-3 border-t-[0.5px] border-kb-hairline bg-kb-well/35 p-3.5">
          {(input !== undefined || output !== undefined) && (
            <div data-slot="execution-raw-detail" className="grid min-w-0 grid-cols-1 gap-3">
              {input !== undefined && (
                <section className="grid min-w-0 grid-cols-1 gap-1.5">
                  <h4 className="cue-label m-0">参数</h4>
                  <pre className="m-0 max-h-48 min-w-0 max-w-full overflow-auto rounded-kb-ribbon bg-kb-surface/85 p-3 font-mono text-[0.75rem] leading-[1.625] text-kb-ink">
                    {print(input)}
                  </pre>
                </section>
              )}
              {output !== undefined && (
                <section className="grid min-w-0 grid-cols-1 gap-1.5">
                  <h4 className={cn('cue-label m-0', status === 'error' && 'text-kb-danger')}>
                    {status === 'error' ? '错误' : '结果'}
                  </h4>
                  <pre
                    className={cn(
                      'm-0 max-h-48 min-w-0 max-w-full overflow-auto rounded-kb-ribbon bg-kb-surface/85 p-3 font-mono text-[0.75rem] leading-[1.625] text-kb-ink',
                      status === 'error' && 'bg-kb-danger-tint/60 text-kb-danger',
                    )}
                  >
                    {print(output)}
                  </pre>
                </section>
              )}
            </div>
          )}
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function StatusMark({ status }: { status: ToolStatus }) {
  if (status === 'running') return <Spinner size="sm" className="text-foreground" label="执行中" />;
  if (status === 'pending') return <CircleDashedIcon className="size-4" aria-label="待处理" />;
  if (status === 'error') return <AlertTriangleIcon className="size-4 text-destructive" aria-label="失败" />;
  return (
    <span className="grid size-4 place-items-center rounded-full bg-signal text-signal-foreground" aria-label="已返回">
      <CheckIcon className="size-2.5" strokeWidth={3.5} />
    </span>
  );
}

export type { ToolProps, ToolStatus };
export { Tool };
