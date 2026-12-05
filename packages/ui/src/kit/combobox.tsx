import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { Children, isValidElement, type ReactNode, useId, useRef, useState } from 'react';
import { Button } from './button';
import { cn } from './cn';
import { Input } from './input';
import { Popover, PopoverContent } from './popover';

export type ComboboxProps = {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  id?: string | undefined;
  name?: string | undefined;
  disabled?: boolean | undefined;
  className?: string | undefined;
  searchPlaceholder?: string | undefined;
  'aria-label': string;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
};
type Option = { value: string; children: ReactNode; disabled?: boolean };
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
}

/** Editable selection: IDs remain authoritative, including unknown IDs and the empty root ID. */
export function Combobox({
  value,
  onValueChange,
  children,
  disabled,
  className,
  name,
  searchPlaceholder = '搜索选项…',
  ...a11y
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const restoringFocus = useRef(false);
  const uid = useId();
  const options = Children.toArray(children)
    .filter(isValidElement<Option>)
    .map(option => option.props);
  const visible = options.filter(option => {
    const needle = query.trim().toLocaleLowerCase();
    const haystack = `${option.value} ${textOf(option.children)}`.toLocaleLowerCase();
    let index = 0;
    for (const character of haystack) if (character === needle[index]) index++;
    return index === needle.length;
  });
  const enabled = visible.filter(option => !option.disabled);
  const activeValue = enabled.some(option => option.value === active)
    ? active
    : (enabled.find(option => option.value === value)?.value ?? enabled[0]?.value ?? null);
  const optionId = (id: string) => `${uid}-option-${encodeURIComponent(id)}`;
  const changeOpen = (next: boolean) => {
    setOpen(next && !disabled);
    if (!next) {
      setQuery('');
      setActive(null);
    }
  };
  const focusInput = () => {
    restoringFocus.current = true;
    input.current?.focus({ preventScroll: true });
    restoringFocus.current = false;
  };
  const choose = (next: string) => {
    if (disabled || !enabled.some(option => option.value === next)) return;
    onValueChange(next);
    changeOpen(false);
    focusInput();
  };
  return (
    <Popover open={open && !disabled} onOpenChange={changeOpen}>
      {name !== undefined && <input type="hidden" name={name} value={value} disabled={disabled} />}
      <PopoverPrimitive.Anchor asChild>
        <div ref={anchor} className={cn('relative flex min-w-0 items-center', className)}>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 size-4 text-kb-ink-2" />
          <Input
            {...a11y}
            ref={input}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open && !disabled}
            aria-controls={open ? `${uid}-list` : undefined}
            aria-activedescendant={open && activeValue !== null ? optionId(activeValue) : undefined}
            autoComplete="off"
            disabled={disabled}
            className="w-full min-w-0 pl-9 pr-9"
            value={open ? query : textOf(options.find(option => option.value === value)?.children ?? value)}
            placeholder={searchPlaceholder}
            onFocus={() => {
              if (!restoringFocus.current) changeOpen(true);
            }}
            onClick={() => changeOpen(true)}
            onChange={event => {
              changeOpen(true);
              setQuery(event.target.value);
              setActive(null);
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) {
                event.stopPropagation();
                return;
              }
              if (event.key === 'Escape' && open) {
                event.preventDefault();
                event.stopPropagation();
                changeOpen(false);
                return;
              }
              if (event.key === 'Tab') {
                changeOpen(false);
                return;
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                if (open && activeValue !== null) choose(activeValue);
                else changeOpen(true);
                return;
              }
              if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                if (!open) {
                  if (event.key.startsWith('Arrow')) {
                    event.preventDefault();
                    changeOpen(true);
                  }
                  return;
                }
                event.preventDefault();
                const index = enabled.findIndex(option => option.value === activeValue);
                const next =
                  event.key === 'Home'
                    ? enabled[0]
                    : event.key === 'End'
                      ? enabled.at(-1)
                      : enabled[(index + (event.key === 'ArrowUp' ? -1 : 1) + enabled.length) % enabled.length];
                if (next) {
                  setActive(next.value);
                  document.getElementById(optionId(next.value))?.scrollIntoView({ block: 'nearest' });
                }
              }
            }}
          />
          <Button
            variant="ghost"
            aria-label={`展开${a11y['aria-label']}`}
            disabled={disabled}
            className="absolute right-1 size-7 rounded-full p-0 text-kb-ink-2 hover:text-kb-ink"
            tabIndex={-1}
            onPointerDown={event => event.preventDefault()}
            onClick={() => {
              changeOpen(!open);
              focusInput();
            }}
          >
            <ChevronsUpDown aria-hidden="true" />
          </Button>
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-[180px] p-1.5"
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
        onInteractOutside={event => {
          if (anchor.current?.contains(event.target as Node)) event.preventDefault();
        }}
        onEscapeKeyDown={event => {
          if (event.isComposing) event.preventDefault();
        }}
      >
        <div
          id={`${uid}-list`}
          role="listbox"
          aria-label={`${a11y['aria-label']}候选项`}
          className="max-h-64 overflow-y-auto"
        >
          {visible.map(option => (
            <Button
              key={option.value}
              id={optionId(option.value)}
              role="option"
              aria-selected={value === option.value}
              variant="ghost"
              disabled={option.disabled}
              tabIndex={-1}
              className={cn(
                'flex h-auto min-h-8 w-full justify-start whitespace-normal rounded-kb-ribbon px-2.5 py-1.5 text-left text-[13px] font-normal',
                value === option.value && 'font-semibold',
                activeValue === option.value && 'bg-kb-well text-kb-ink hover:bg-kb-well',
              )}
              onPointerMove={() => {
                if (!option.disabled) setActive(option.value);
              }}
              onPointerDown={event => event.preventDefault()}
              onClick={() => choose(option.value)}
            >
              <span className="min-w-0 flex-1 break-words">{option.children}</span>
              {value === option.value && <Check aria-hidden="true" className="size-4 shrink-0 text-kb-amber" />}
            </Button>
          ))}
          {!visible.length && (
            <p role="status" className="p-3 text-kb-ink-2">
              没有匹配的选项
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
