'use client';

import {
  Tabs as KitTabs,
  TabsContent as KitTabsContent,
  TabsList as KitTabsList,
  TabsTrigger as KitTabsTrigger,
} from '@dontskb/ui/kit/tabs';
import type * as React from 'react';

import { cn } from './utils';

type TabsVariant = 'segmented' | 'underline';

const Tabs = KitTabs;
const TabsContent = KitTabsContent;

function TabsList({
  className,
  variant = 'segmented',
  ...props
}: Omit<React.ComponentProps<typeof KitTabsList>, 'variant'> & { variant?: TabsVariant }) {
  return (
    <KitTabsList
      variant={variant === 'underline' ? 'underline' : 'pill'}
      className={cn(variant === 'underline' && 'gap-5', className)}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof KitTabsTrigger>) {
  return <KitTabsTrigger className={cn(className)} {...props} />;
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
export type { TabsVariant };
