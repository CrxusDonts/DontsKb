'use client';

import { Spinner } from '@dontskb/ui/kit/spinner';
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import * as React from 'react';

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './command';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { cn } from './utils';

type ModelGroup = { id: string; name: string; models: { id: string; name: string; detail?: string | undefined }[] };

type ModelSelectorProps = {
  groups: ModelGroup[];
  value: string | undefined;
  label: string;
  align: 'start' | 'end';
  disabled: boolean;
  pending: boolean;
  unavailable: boolean;
  notice?: React.ReactNode;
  suffix?: React.ReactNode;
  footer?: React.ReactNode;
  keepOpenOnSelect?: boolean | undefined;
  title?: string | undefined;
  ariaLabel?: string | undefined;
  labelClassName?: string | undefined;
  popoverClassName?: string | undefined;
  onValueChange: (id: string) => void;
  className?: string;
};

function ProviderMark({ provider, compact = false }: { provider: string; compact?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-full bg-kb-well font-semibold text-kb-ink-2 ring-[0.5px] ring-inset ring-kb-hairline',
        compact ? 'size-4 text-[0.5625rem] @max-[380px]:hidden' : 'size-5 text-[0.625rem]',
      )}
    >
      {provider[0]}
    </span>
  );
}

/**
 * Pick the model for the next message. The compact pill fits a composer toolbar; the list searches by name,
 * provider or tag and shows context size and capabilities at a glance, grouped by provider.
 */
function ModelSelector({
  groups,
  value,
  label,
  align,
  disabled,
  pending,
  unavailable,
  notice,
  suffix,
  footer,
  keepOpenOnSelect = false,
  title,
  ariaLabel,
  labelClassName,
  popoverClassName,
  onValueChange,
  className,
}: ModelSelectorProps) {
  const [open, setOpen] = React.useState(false);
  const current = groups.find(group => group.models.some(m => m.id === value));
  const description = React.useId();
  const search = React.useRef<HTMLInputElement>(null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel ?? '选择会话模型'}
          aria-describedby={description}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
            }
          }}
          title={title ?? label}
          disabled={disabled}
          aria-busy={pending || undefined}
          className={cn(
            "relative flex h-7 min-w-0 items-center gap-1 rounded-full bg-transparent px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:bg-muted data-[state=open]:text-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
            className,
          )}
        >
          {pending ? <Spinner /> : current && <ProviderMark provider={current.name} compact />}
          <span id={description} className="flex min-w-0 items-center gap-1">
            <span className={cn('min-w-0 truncate font-medium', labelClassName)}>{label}</span>
            {suffix}
          </span>
          {notice && !pending && (
            <span role="alert" className="shrink-0 text-xs text-destructive">
              切换失败
            </span>
          )}
          <ChevronDownIcon className="size-3 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      {open && (
        <PopoverContent
          onOpenAutoFocus={event => {
            event.preventDefault();
            search.current?.focus();
          }}
          align={align}
          className={cn(
            'flex max-h-[min(70dvh,420px)] w-[296px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0',
            popoverClassName,
          )}
        >
          {notice}
          <Command className="min-h-0 flex-1 rounded-none" {...(value ? { defaultValue: value } : {})}>
            <CommandInput ref={search} aria-label="搜索模型" placeholder="搜索模型…" />
            <CommandList className="max-h-60 min-h-0 flex-1 overflow-y-auto">
              <CommandEmpty>没有符合条件的模型。</CommandEmpty>
              {groups.map(group => (
                <CommandGroup key={group.id} heading={group.name}>
                  {group.models.map(m => (
                    <CommandItem
                      key={m.id}
                      value={m.id}
                      keywords={[m.name, group.name, m.detail ?? '']}
                      aria-current={m.id === value ? true : undefined}
                      disabled={unavailable}
                      onSelect={() => {
                        if (m.id !== value) onValueChange(m.id);
                        if (!keepOpenOnSelect) setOpen(false);
                      }}
                    >
                      <ProviderMark provider={group.name} />
                      <span className="grid flex-1">
                        <span className="font-medium">{m.name}</span>
                        {m.detail && <span className="font-mono text-xs text-muted-foreground">{m.detail}</span>}
                      </span>
                      {m.id === value && <CheckIcon aria-hidden className="size-4 !text-kb-amber" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
          {footer ? <div className="shrink-0">{footer}</div> : null}
        </PopoverContent>
      )}
    </Popover>
  );
}

export type { ModelGroup, ModelSelectorProps };
export { ModelSelector };
