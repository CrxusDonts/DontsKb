// Adapted from BeUI MIT registry; see ../../provenance.json.
import type { ReactNode } from 'react';

import { cn } from '../../utils';

export interface ThinkingShimmerProps {
  /** Loading message shown to the user. */
  children?: ReactNode;
  /** Seconds taken for one shimmer pass. */
  duration?: number;
  className?: string | undefined;
}

export function ThinkingShimmer({
  children = '正在处理…',

  className,
}: ThinkingShimmerProps) {
  return <span className={cn('font-medium', className)}>{children}</span>;
}
