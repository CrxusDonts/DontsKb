import type { ComponentProps } from 'react';
import { Button } from './button';

/** Editor commands retain their native handlers; the feature owns selection bookmarks. */
export function ToolbarButton(props: ComponentProps<typeof Button>) {
  return <Button variant="ghost" size="sm" {...props} />;
}

export function IconButton(props: ComponentProps<typeof Button> & { 'aria-label': string }) {
  return <Button variant="ghost" size="icon" {...props} />;
}
