import { Collapsible } from 'radix-ui';
import type { ReactNode } from 'react';

/** The existing trigger owns its label, expanded state and keyboard behavior. */
export function DisclosureBody({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <Collapsible.Root open={open} asChild>
      <Collapsible.Content id={id} data-slot="disclosure-body" inert={!open} aria-hidden={!open || undefined}>
        {children}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
