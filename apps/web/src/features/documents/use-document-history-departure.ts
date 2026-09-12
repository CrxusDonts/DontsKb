import { useEffect, useRef } from 'react';
import type { DocumentDepartureGuard } from './document-departure';

function historyIndex(state: unknown): number | undefined {
  if (typeof state !== 'object' || state === null || !('__TSR_index' in state)) return undefined;
  return typeof state.__TSR_index === 'number' ? state.__TSR_index : undefined;
}

export function useDocumentHistoryDepartureGuard({
  currentPathname,
  getGuard,
  registerHistoryGuard,
}: {
  currentPathname: string;
  getGuard: () => DocumentDepartureGuard | undefined;
  registerHistoryGuard: (guard: (event: PopStateEvent) => void) => () => void;
}) {
  const currentIndexRef = useRef(historyIndex(window.history.state));

  useEffect(() => {
    currentIndexRef.current = historyIndex(window.history.state);
  }, [currentPathname]);

  useEffect(() => {
    let restoration: { resumeDelta: number; guard?: DocumentDepartureGuard } | undefined;
    let resumingAcceptedLocation = false;

    const guardHistoryTraversal = (event: PopStateEvent) => {
      const nextIndex = historyIndex(event.state);
      if (resumingAcceptedLocation) {
        resumingAcceptedLocation = false;
        currentIndexRef.current = nextIndex;
        return;
      }
      if (restoration !== undefined) {
        const restored = restoration;
        restoration = undefined;
        currentIndexRef.current = nextIndex;
        event.stopImmediatePropagation();
        if (restored.guard !== undefined) {
          void restored
            .guard()
            .then(allowed => {
              if (!allowed) return;
              resumingAcceptedLocation = true;
              window.history.go(restored.resumeDelta);
            })
            .catch(() => {
              /* A failed guard keeps the current document mounted. */
            });
        }
        return;
      }
      if (window.location.pathname === currentPathname) {
        currentIndexRef.current = nextIndex;
        return;
      }
      const currentIndex = currentIndexRef.current;
      if (currentIndex === undefined || nextIndex === undefined) return;

      const guard = getGuard();
      if (guard === undefined) {
        currentIndexRef.current = nextIndex;
        return;
      }
      const rollback = currentIndex - nextIndex;
      if (rollback === 0) return;
      restoration = { resumeDelta: nextIndex - currentIndex, guard };
      event.stopImmediatePropagation();
      window.history.go(rollback);
    };

    return registerHistoryGuard(guardHistoryTraversal);
  }, [currentPathname, getGuard, registerHistoryGuard]);
}
