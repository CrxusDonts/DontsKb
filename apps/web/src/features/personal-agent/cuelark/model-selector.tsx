'use client';

import { Spinner } from '@dontskb/ui/kit/spinner';

import * as React from 'react';
import { CheckIcon, ChevronDownIcon } from 'lucide-react';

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
  onValueChange: (id: string) => void;
  className?: string;
};

const tint = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

function ProviderMark({ provider, compact = false }: { provider: string; compact?: boolean }) {
  const h = tint(provider);
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center font-semibold ring-1 ring-inset ring-black/5 dark:ring-white/10',
        'bg-[oklch(0.92_0.05_var(--pm-h))] text-[oklch(0.38_0.1_var(--pm-h))]',
        'dark:bg-[oklch(0.28_0.05_var(--pm-h))] dark:text-[oklch(0.84_0.08_var(--pm-h))]',
        compact ? 'size-4 rounded-full text-[0.5625rem]' : 'size-5 rounded-md text-[0.625rem]',
      )}
      style={{ '--pm-h': String(h) } as React.CSSProperties}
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
          aria-label="选择会话模型"
          aria-describedby={description}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
            }
          }}
          title={label}
          disabled={disabled}
          aria-busy={pending || undefined}
          className={cn(
            "relative flex h-7 min-w-0 items-center gap-1 rounded-full bg-transparent px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:bg-muted data-[state=open]:text-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
            className,
          )}
        >
          {pending ? <Spinner /> : current && <ProviderMark provider={current.name} compact />}
          <span id={description} className="min-w-0 truncate font-medium">
            {label}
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
          className="w-72 max-w-[calc(100vw-2rem)] p-0"
        >
          {notice}
          <Command {...(value ? { defaultValue: value } : {})}>
            <CommandInput ref={search} aria-label="搜索模型" placeholder="搜索模型…" />
            <CommandList>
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
                        setOpen(false);
                      }}
                    >
                      <ProviderMark provider={group.name} />
                      <span className="grid flex-1">
                        <span className="font-medium">{m.name}</span>
                        {m.detail && <span className="font-mono text-xs text-muted-foreground">{m.detail}</span>}
                      </span>
                      {m.id === value && <CheckIcon aria-hidden className="size-4 !text-foreground" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      )}
    </Popover>
  );
}

export { ModelSelector };
export type { ModelGroup, ModelSelectorProps };
