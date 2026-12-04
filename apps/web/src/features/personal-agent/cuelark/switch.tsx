'use client';

import { Switch as KitSwitch } from '@dontskb/ui/kit/switch';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';

import { cn } from './utils';

const switchVariants = cva('', {
  variants: {
    size: {
      sm: 'scale-90 origin-center',
      md: '',
      lg: 'scale-110 origin-center',
    },
  },
  defaultVariants: { size: 'md' },
});

type SwitchProps = React.ComponentProps<typeof KitSwitch> & VariantProps<typeof switchVariants>;

function Switch({ className, size = 'md', ...props }: SwitchProps) {
  return <KitSwitch className={cn(switchVariants({ size }), className)} {...props} />;
}

export { Switch, switchVariants };
export type { SwitchProps };
