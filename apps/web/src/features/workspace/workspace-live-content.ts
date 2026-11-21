import { createContext, useContext, useSyncExternalStore } from 'react';
import type { WorkspaceShellProps } from './workspace-shell';

export type WorkspaceLiveContent = Pick<
  WorkspaceShellProps,
  'currentDocumentId' | 'documentContent' | 'history' | 'currentPageAction' | 'referenceTargets' | 'backlinks'
>;
export function createWorkspaceLiveContent() {
  let snapshot: WorkspaceLiveContent = {};
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(next: WorkspaceLiveContent) {
      if (
        Object.keys(next).every(key =>
          Object.is(next[key as keyof WorkspaceLiveContent], snapshot[key as keyof WorkspaceLiveContent]),
        ) &&
        Object.keys(next).length === Object.keys(snapshot).length
      )
        return;
      snapshot = next;
      listeners.forEach(listener => listener());
    },
    reset() {
      if (Object.keys(snapshot).length === 0) return;
      snapshot = {};
      listeners.forEach(listener => listener());
    },
  };
}
export const WorkspaceLiveContext = createContext<ReturnType<typeof createWorkspaceLiveContent> | null>(null);
const noSubscription = () => () => {};
const noSnapshot = () => undefined;
export function useWorkspaceLiveContent(documentId?: string) {
  const store = useContext(WorkspaceLiveContext);
  const snapshot = useSyncExternalStore(
    store?.subscribe ?? noSubscription,
    store?.getSnapshot ?? noSnapshot,
    store?.getSnapshot ?? noSnapshot,
  );
  // During a page handoff, never pair the previous page's metadata with new content.
  return snapshot?.currentDocumentId === documentId ? snapshot : undefined;
}
