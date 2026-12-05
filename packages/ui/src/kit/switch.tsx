import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer group/switch relative inline-flex h-[22px] w-[38px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 outline-none focus-visible:outline-hidden',
        'focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        className,
      )}
      {...props}
    >
      <span
        data-slot="switch-track"
        className="pointer-events-none inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border border-kb-hairline/80 bg-kb-well transition-colors duration-150 ease-(--kb-ease-out) dark:border-kb-line-strong/80 dark:bg-kb-control group-hover/switch:border-kb-control group-data-[state=checked]/switch:border-kb-amber group-data-[state=checked]/switch:bg-kb-amber"
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="block size-[18px] shrink-0 translate-x-[1px] rounded-full border border-transparent bg-white shadow-kb-segment transition-[transform,width] duration-150 ease-(--kb-ease-out) motion-reduce:transition-none data-[state=checked]:translate-x-[17px] motion-safe:group-active/switch:w-5 motion-safe:group-active/switch:data-[state=checked]:translate-x-[15px]"
        />
      </span>
    </SwitchPrimitive.Root>
  );
}
