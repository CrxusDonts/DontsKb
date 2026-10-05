import { CaretDownIcon, CaretUpIcon, CheckIcon } from '@phosphor-icons/react';
import * as Select from '@radix-ui/react-select';
import { Children, isValidElement, type ReactNode, useRef, useState } from 'react';
import { twMerge } from 'tailwind-merge';
import './brand-select.css';

type OptionProps = { value: string; children: ReactNode; disabled?: boolean };

/** Keep option declarations readable at call sites while sharing one accessible popup. */
export function BrandSelect({
  value,
  onValueChange,
  children,
  renderIcon,
  disabled = false,
  variant = 'default',
  className = '',
  id,
  'aria-label': label,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: Readonly<{
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  renderIcon?: (value: string) => ReactNode;
  disabled?: boolean;
  variant?: 'default' | 'ghost';
  className?: string;
  id?: string;
  'aria-label': string;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
}>) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = Children.toArray(children).filter(element => isValidElement<OptionProps>(element));
  return (
    <Select.Root
      open={open}
      onOpenChange={setOpen}
      value={`value:${value}`}
      onValueChange={next => onValueChange(next.slice(6))}
      disabled={disabled}
    >
      <Select.Trigger
        ref={trigger}
        id={id}
        className={twMerge(
          'brand-select-trigger inline-flex min-h-8 min-w-0 max-w-full items-center justify-between gap-2 rounded-lg border border-solid border-subtle bg-raised px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-hover data-[state=open]:border-strong data-disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus pointer-coarse:min-h-11 [&>span:first-child]:truncate [&>span:last-child]:flex [&>span:last-child]:shrink-0 [&>span:last-child]:text-muted',
          variant === 'ghost' ? 'border-transparent bg-transparent text-muted' : '',
          className,
        )}
        data-variant={variant}
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={invalid}
      >
        <Select.Value />
        <Select.Icon>
          <CaretDownIcon size={14} aria-hidden="true" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal container={trigger.current?.closest('dialog') ?? undefined}>
        <Select.Content
          aria-label={label}
          className="brand-select-content z-[1000] box-border max-h-[min(22rem,var(--radix-select-content-available-height))] min-w-[max(10rem,var(--radix-select-trigger-width))] max-w-[min(24rem,calc(100vw-24px))] overflow-hidden rounded-xl border border-solid border-subtle bg-raised p-1 font-ui text-sm leading-relaxed text-foreground shadow-[var(--shadow-overlay)]"
          position="popper"
          sideOffset={5}
          collisionPadding={12}
          contentEditable={false}
          onEscapeKeyDown={event => event.stopPropagation()}
        >
          <Select.ScrollUpButton className="brand-select-scroll flex justify-center py-1 text-muted">
            <CaretUpIcon size={14} />
          </Select.ScrollUpButton>
          <Select.Viewport>
            {options.map(option => (
              <Select.Item
                key={option.props.value}
                value={`value:${option.props.value}`}
                disabled={option.props.disabled ?? false}
                className="brand-select-item relative flex min-h-9 items-center justify-between gap-4 rounded-lg px-3 py-2 outline-none select-none cursor-default [overflow-wrap:anywhere] data-[state=checked]:bg-selected data-[state=checked]:text-accent data-[state=checked]:font-medium data-highlighted:bg-hover data-highlighted:shadow-[inset_0_0_0_1px_var(--border-strong)] data-disabled:opacity-50 pointer-coarse:min-h-11"
              >
                {renderIcon?.(option.props.value)}
                <Select.ItemText>
                  <span className="brand-select-item-label min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {option.props.children}
                  </span>
                </Select.ItemText>
                <Select.ItemIndicator>
                  <CheckIcon size={16} aria-hidden="true" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="brand-select-scroll flex justify-center py-1 text-muted">
            <CaretDownIcon size={14} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
