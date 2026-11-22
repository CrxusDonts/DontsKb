import type { HTMLAttributes } from 'react';
import { cn } from './cn';

/** Warm Editorial 设计系统骨架块：默认静默（aria-hidden），仅走合成层微呼吸动效并在降动效下静止。 */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn('rounded-md bg-kb-control/55 kb-skeleton', className)} {...props} />;
}
