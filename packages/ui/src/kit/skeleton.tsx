import type { HTMLAttributes } from 'react';
import { cn } from './cn';

/** Native 设计系统骨架块：默认静默（aria-hidden），采用 Well 凹槽底并走合成层微呼吸动效，降动效下静止。 */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn('rounded-kb-ribbon bg-kb-well kb-skeleton', className)} {...props} />;
}
