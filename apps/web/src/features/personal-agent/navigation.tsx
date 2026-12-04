import * as TanStackRouter from '@tanstack/react-router';
import type { ComponentProps, MouseEvent } from 'react';
import { useCallback } from 'react';

type OptionalRouter = {
  navigate: (options: { href: string }) => Promise<unknown> | void;
};

function useOptionalRouter(): OptionalRouter | null {
  if (typeof TanStackRouter.useRouter !== 'function') return null;
  try {
    const router = TanStackRouter.useRouter({ warn: false }) as unknown as OptionalRouter | undefined;
    return router && typeof router.navigate === 'function' ? router : null;
  } catch {
    return null;
  }
}

function isPlainInternalClick(event: MouseEvent<HTMLAnchorElement>, href: string | undefined): href is string {
  return (
    Boolean(href) &&
    href!.startsWith('/') &&
    !href!.startsWith('//') &&
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey
  );
}

/**
 * Imperative SPA navigation helper for internal `/documents`, `/captures`, `/settings`, and `/agent` URLs.
 * Uses TanStack Router when mounted inside the app router, falling back to `window.location.assign` in isolated tests.
 */
export function useAgentNavigate() {
  const router = useOptionalRouter();
  return useCallback(
    (href: string) => {
      if (router) {
        void router.navigate({ href });
        return;
      }
      window.location.assign(href);
    },
    [router],
  );
}

/**
 * Internal SPA anchor that preserves native `<a href>` semantics (middle-click, right-click, `getByRole('link')`)
 * while routing plain left-clicks through TanStack Router so active SSE streams are never reloaded.
 */
export function AgentInternalLink({ href, onClick, ...props }: ComponentProps<'a'>) {
  const router = useOptionalRouter();
  return (
    <a
      href={href}
      onClick={event => {
        onClick?.(event);
        if (router && isPlainInternalClick(event, href)) {
          event.preventDefault();
          void router.navigate({ href });
        }
      }}
      {...props}
    />
  );
}
