import { CheckIcon, ChevronDownIcon, ShieldCheckIcon, ZapIcon } from 'lucide-react';

import { Button } from '../cuelark/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../cuelark/dropdown-menu';
import { cn } from '../cuelark/utils';

export type ApprovalMode = 'default' | 'bypass';

export function AgentApprovalControl({
  mode,
  onChange,
  disabled,
  busy = false,
  error,
  compact = false,
}: {
  mode: ApprovalMode;
  onChange: (next: ApprovalMode) => void | Promise<unknown>;
  disabled?: boolean | undefined;
  busy?: boolean | undefined;
  error?: string | null | undefined;
  compact?: boolean | undefined;
}) {
  const bypass = mode === 'bypass';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={disabled || busy}
          aria-label={bypass ? '当前为 Bypass 免审批模式，点击切换' : '当前为默认审批模式，点击切换'}
          data-approval-mode={mode}
          className={cn(
            'cuelark-agent h-7 shrink-0 gap-1 rounded-full px-2 @max-[400px]:px-1.5 text-xs font-medium transition-colors',
            bypass
              ? 'border border-amber-500/40 bg-amber-500/12 text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/12 dark:text-amber-300 dark:hover:bg-amber-400/20'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          {bypass ? (
            <ZapIcon aria-hidden="true" className="size-3.5 shrink-0" />
          ) : (
            <ShieldCheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          {compact ? (
            <span className="truncate">{bypass ? 'Bypass' : '审批'}</span>
          ) : (
            <>
              <span className="truncate @max-[400px]:hidden">{bypass ? 'Bypass 免审批' : '默认审批'}</span>
              <span className="hidden truncate @max-[400px]:inline">{bypass ? 'Bypass' : '审批'}</span>
            </>
          )}
          <ChevronDownIcon aria-hidden="true" className="size-3 shrink-0 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1.5rem)]">
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
          本对话执行与写入审批策略
        </DropdownMenuLabel>
        {error ? (
          <div role="alert" className="mx-1 mb-1 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
            {error}
          </div>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            if (mode !== 'default') void onChange('default');
          }}
        >
          <ShieldCheckIcon aria-hidden="true" className="mt-0.5 size-4 self-start text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 font-medium">
              <span>默认审批</span>
              {mode === 'default' ? <CheckIcon aria-hidden="true" className="size-3.5 text-foreground" /> : null}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
              新建、修改文章和外部写入前先暂停确认
            </p>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            if (mode !== 'bypass') void onChange('bypass');
          }}
        >
          <ZapIcon aria-hidden="true" className="mt-0.5 size-4 self-start text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 font-medium">
              <span>Bypass 免审批</span>
              {mode === 'bypass' ? (
                <CheckIcon aria-hidden="true" className="size-3.5 text-amber-600 dark:text-amber-400" />
              ) : null}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
              文章写入、收集和已授权操作自动执行；提问澄清与新授权仍暂停
            </p>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
