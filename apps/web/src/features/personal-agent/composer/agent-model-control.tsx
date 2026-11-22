import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Check, ChevronDown, LoaderCircle, RotateCw } from 'lucide-react';
import { useId } from 'react';

export interface AgentModelChoice {
  label: string;
  choices: { id: string; name: string }[];
  selectedId?: string | undefined;
  onChoose: (id: string) => Promise<unknown>;
  pending: boolean;
  error?: string | null | undefined;
  unresolved?: boolean | undefined;
  onRetry?: (() => Promise<unknown>) | undefined;
}

export function AgentModelControl({
  choice,
  disabled,
  align = 'end',
}: {
  choice: AgentModelChoice;
  disabled: boolean;
  align?: 'start' | 'end';
}) {
  const errorId = useId();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="选择会话模型"
          aria-busy={choice.pending || undefined}
          aria-describedby={choice.error && !choice.pending ? errorId : undefined}
          disabled={choice.pending || disabled}
          className="h-7 min-w-0 max-w-full shrink gap-1.5 rounded-kb-menu-item border border-kb-line bg-kb-sidebar px-2.5 text-xs font-normal text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-hover hover:text-kb-fg"
        >
          {choice.pending && <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />}
          <span className="max-w-28 truncate @[420px]:max-w-44">{choice.label}</span>
          {!!choice.error && !choice.pending && (
            <span id={errorId} role="alert" className="shrink-0 text-xs text-kb-warning">
              切换失败
            </span>
          )}
          {!choice.pending && <ChevronDown aria-hidden className="size-3 shrink-0 opacity-70" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="max-w-[calc(100vw-2rem)]">
        {choice.error && (
          <DropdownMenuLabel className="max-w-64 whitespace-normal text-xs font-normal text-kb-fg-muted">
            {choice.error}
          </DropdownMenuLabel>
        )}
        {choice.unresolved && choice.onRetry && (
          <>
            <DropdownMenuItem onSelect={() => void choice.onRetry?.()}>
              <RotateCw aria-hidden />
              重试切换
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {choice.choices.map(model => (
          <DropdownMenuItem key={model.id} disabled={choice.unresolved} onSelect={() => void choice.onChoose(model.id)}>
            <span className="min-w-0 flex-1 truncate">{model.name}</span>
            {model.id === choice.selectedId && <Check aria-label="当前模型" className="ml-3" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
