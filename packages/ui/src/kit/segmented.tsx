import { ToggleGroup } from 'radix-ui';
import { cn } from './cn';
import { SelectionIndicator } from './selection-indicator';

export type SegmentedProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string; disabled?: boolean }>;
  'aria-label': string;
  size?: 'sm' | 'md';
};

export function Segmented<T extends string>({
  value,
  onValueChange,
  options,
  'aria-label': label,
  size = 'md',
}: SegmentedProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      data-slot="segmented"
      aria-label={label}
      value={value}
      onValueChange={next => {
        const option = options.find(option => option.value === next);
        if (option) onValueChange(option.value);
      }}
      className="relative isolate inline-flex w-fit items-center rounded-kb-control border border-kb-line/60 bg-kb-sidebar p-[3px]"
    >
      <SelectionIndicator />
      {options.map(option => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) {
              event.stopPropagation();
              return;
            }
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const enabled = options.filter(item => !item.disabled);
            const current = enabled.findIndex(item => item.value === option.value);
            const next =
              event.key === 'Home'
                ? enabled[0]
                : event.key === 'End'
                  ? enabled.at(-1)
                  : enabled[(current + (event.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length];
            if (next) {
              const buttons =
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[data-slot="segmented-item"]');
              buttons?.[options.indexOf(next)]?.focus();
              onValueChange(next.value);
            }
          }}
          data-slot="segmented-item"
          className={cn(
            'relative inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-kb-menu-item border-0 bg-transparent px-2.5 font-medium text-kb-fg-muted outline-none focus-visible:outline-hidden',
            "transition-[color,background-color,box-shadow] duration-(--kb-dur-fast) hover:text-kb-fg focus-visible:z-10 focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
            'data-[state=on]:bg-kb-surface data-[state=on]:font-semibold data-[state=on]:text-kb-fg data-[state=on]:shadow-kb-card forced-colors:data-[state=on]:border forced-colors:data-[state=on]:border-current',
            size === 'sm' ? 'h-6 text-[12px] pointer-coarse:h-8' : 'h-7 text-[13px] pointer-coarse:h-8',
          )}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
