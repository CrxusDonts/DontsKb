import { Check, Minus } from 'lucide-react';
import { Checkbox as CheckboxPrimitive } from 'radix-ui';
import { type ComponentProps, useLayoutEffect, useRef } from 'react';
import { cn } from './cn';

export function Checkbox({
  className,
  mixed = false,
  ref,
  ...props
}: ComponentProps<typeof CheckboxPrimitive.Root> & { mixed?: boolean }) {
  const button = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const native = button.current?.nextElementSibling;
    if (native instanceof HTMLInputElement) native.indeterminate = mixed || props.checked === 'indeterminate';
  }, [mixed, props.checked]);
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      ref={node => {
        button.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      className={cn(
        'peer relative inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[calc(var(--kb-radius-control)/2)] border border-kb-control bg-kb-subtle/60 p-0 text-kb-fg outline-none focus-visible:outline-hidden',
        'transition-[color,background-color,border-color,transform] duration-(--kb-dur-fast) ease-(--kb-ease-out) hover:border-kb-fg-faint focus-visible:border-kb-primary focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-invalid:border-kb-danger motion-safe:active:scale-95',
        'disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-kb-primary data-[state=checked]:bg-kb-primary data-[state=checked]:text-kb-on-primary',
        'data-[state=indeterminate]:border-kb-primary data-[state=indeterminate]:bg-kb-primary data-[state=indeterminate]:text-kb-on-primary',
        // 扩大触控命中区，保留 16px 的视觉尺寸。
        "pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 pointer-coarse:after:-translate-x-1/2 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']",
        className,
      )}
      {...props}
      {...(mixed ? { 'aria-checked': 'mixed' as const } : {})}
    >
      <CheckboxPrimitive.Indicator
        forceMount={mixed ? true : undefined}
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current motion-safe:animate-[kb-check-pop_140ms_var(--kb-ease-out)]"
      >
        {mixed ? <Minus className="size-3.5" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
