import { Children, isValidElement, type ReactNode, useRef, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';

/** Fixture boundary maps its empty root ID to Radix's nonempty item values. */
export function ChoiceSelect({
  value,
  onValueChange,
  children,
  name,
  'aria-label': label,
}: {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  name?: string | undefined;
  'aria-label': string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [container, setContainer] = useState<HTMLElement | undefined>();
  return (
    <>
      {name !== undefined && <input type="hidden" name={name} value={value} />}
      <Select
        value={value || '__root__'}
        onOpenChange={open => {
          if (open) setContainer(trigger.current?.closest('dialog') ?? undefined);
        }}
        onValueChange={next => onValueChange(next === '__root__' ? '' : next)}
      >
        <SelectTrigger ref={trigger} aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent container={container}>
          {Children.toArray(children)
            .filter(isValidElement<{ value: string; disabled?: boolean; children: ReactNode }>)
            .map(child => (
              <SelectItem
                key={child.props.value}
                value={child.props.value || '__root__'}
                disabled={child.props.disabled}
              >
                {child.props.children}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </>
  );
}
