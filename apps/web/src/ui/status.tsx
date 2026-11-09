import { Badge as KitBadge } from '@dontskb/ui/kit/badge';
import type { ReactNode } from 'react';
type StatusProps = { children: ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'error'; className?: string };
export function Badge({ tone = 'neutral', ...props }: StatusProps) {
  return <KitBadge tone={tone === 'error' ? 'danger' : tone} {...props} />;
}
export function Status(props: StatusProps) {
  return (
    <span role="status">
      <Badge {...props} />
    </span>
  );
}
