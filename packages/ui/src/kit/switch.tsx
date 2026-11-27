import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer group/switch relative inline-flex h-5 w-[34px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 outline-none focus-visible:outline-hidden',
        'focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        className,
      )}
      {...props}
    >
      <span
        data-slot="switch-track"
        className="pointer-events-none inline-flex h-5 w-[34px] shrink-0 items-center rounded-full border border-kb-line-strong/70 bg-kb-control/90 transition-colors duration-150 ease-(--kb-ease-out) group-hover/switch:border-kb-control group-data-[state=checked]/switch:border-kb-primary group-data-[state=checked]/switch:bg-kb-primary"
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="block size-4 shrink-0 translate-x-px rounded-full border border-transparent bg-kb-surface shadow-xs transition-[transform,width] duration-150 ease-(--kb-ease-out) motion-reduce:transition-none data-[state=checked]:translate-x-[15px] data-[state=checked]:bg-kb-on-primary dark:bg-kb-fg dark:data-[state=checked]:bg-kb-on-primary motion-safe:group-active/switch:w-[18px] motion-safe:group-active/switch:data-[state=checked]:translate-x-[13px]"
        />
      </span>
    </SwitchPrimitive.Root>
  );
}
