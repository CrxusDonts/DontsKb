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
        className={twMerge('brand-select-trigger', className)}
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
          className="brand-select-content"
          position="popper"
          sideOffset={5}
          collisionPadding={12}
          contentEditable={false}
          onEscapeKeyDown={event => event.stopPropagation()}
        >
          <Select.ScrollUpButton className="brand-select-scroll">
            <CaretUpIcon size={14} />
          </Select.ScrollUpButton>
          <Select.Viewport>
            {options.map(option => (
              <Select.Item
                key={option.props.value}
                value={`value:${option.props.value}`}
                disabled={option.props.disabled ?? false}
                className="brand-select-item"
              >
                {renderIcon?.(option.props.value)}
                <Select.ItemText>
                  <span className="brand-select-item-label">{option.props.children}</span>
                </Select.ItemText>
                <Select.ItemIndicator>
                  <CheckIcon size={16} aria-hidden="true" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="brand-select-scroll">
            <CaretDownIcon size={14} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
