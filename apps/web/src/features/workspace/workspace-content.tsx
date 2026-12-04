import { createContext, createElement, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react';
import { createWorkspaceLiveContent, type WorkspaceLiveContent, WorkspaceLiveContext } from './workspace-live-content';

import { WorkspaceShell, type WorkspaceShellProps } from './workspace-shell';

type ChromeProps = Omit<WorkspaceShellProps, 'editor'>;

const DEFAULT_PENDING_CHROME: ChromeProps = { contentLayout: 'pending' };

interface WorkspaceHostController {
  publish: (owner: symbol, nextLive: WorkspaceLiveContent, nextChrome: ChromeProps) => number;
  unregister: (owner: symbol, generation: number) => void;
}

const WorkspaceHostContext = createContext<WorkspaceHostController | null>(null);

/** The document controller can remount without replacing the workspace chrome. */
export const DocumentChromeRenderer = createContext<((props: WorkspaceShellProps) => ReactNode) | null>(null);

function shallowEqualRecords(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const rightKeys = Object.keys(right);
  return Object.keys(left).length === rightKeys.length && rightKeys.every(key => Object.is(left[key], right[key]));
}

export function DocumentWorkspaceHost({
  children,
  fallbackChrome = DEFAULT_PENDING_CHROME,
}: {
  children: ReactNode;
  fallbackChrome?: ChromeProps;
}) {
  const existingHost = useContext(WorkspaceHostContext);
  const renderChrome = useContext(DocumentChromeRenderer);
  const [chrome, setChrome] = useState<ChromeProps>(fallbackChrome);
  const [live] = useState(createWorkspaceLiveContent);
  const fallbackRef = useRef<ChromeProps>(fallbackChrome);
  fallbackRef.current = fallbackChrome;
  const ownershipRef = useRef<{ activeOwner: symbol | null; activeGeneration: number }>({
    activeOwner: null,
    activeGeneration: 0,
  });

  const [controller] = useState<WorkspaceHostController>(() => ({
    publish(owner, nextLive, nextChrome) {
      const nextGeneration = ownershipRef.current.activeGeneration + 1;
      ownershipRef.current.activeOwner = owner;
      ownershipRef.current.activeGeneration = nextGeneration;
      live.publish(nextLive);
      setChrome(previous =>
        shallowEqualRecords(previous as Record<string, unknown>, nextChrome as Record<string, unknown>)
          ? previous
          : nextChrome,
      );
      return nextGeneration;
    },
    unregister(owner, generation) {
      // Ignore stale cleanups from a previous generation or after another route took ownership.
      if (ownershipRef.current.activeOwner !== owner || ownershipRef.current.activeGeneration !== generation) {
        return;
      }
      ownershipRef.current.activeOwner = null;
      live.reset();
      const nextFallback = fallbackRef.current;
      setChrome(previous =>
        shallowEqualRecords(previous as Record<string, unknown>, nextFallback as Record<string, unknown>)
          ? previous
          : nextFallback,
      );
    },
  }));

  useLayoutEffect(() => {
    if (ownershipRef.current.activeOwner !== null) return;
    const nextFallback = fallbackRef.current;
    setChrome(previous =>
      shallowEqualRecords(previous as Record<string, unknown>, nextFallback as Record<string, unknown>)
        ? previous
        : nextFallback,
    );
  }, [fallbackChrome]);

  if (existingHost !== null) return <>{children}</>;
  return (
    <WorkspaceHostContext.Provider value={controller}>
      <WorkspaceLiveContext.Provider value={live}>
        {renderChrome ? (
          createElement(renderChrome, { ...chrome, editor: children })
        ) : (
          <WorkspaceShell {...chrome} editor={children} />
        )}
      </WorkspaceLiveContext.Provider>
    </WorkspaceHostContext.Provider>
  );
}

export function WorkspaceContent({ editor, ...chrome }: WorkspaceShellProps) {
  const controller = useContext(WorkspaceHostContext);
  const latest = useRef(chrome);
  const callbacks = useRef(new Map<string, (...args: unknown[]) => unknown>());
  const ownerRef = useRef<symbol | null>(null);
  ownerRef.current ??= Symbol('workspace-content');
  const publishedGenerationRef = useRef(0);

  useLayoutEffect(() => {
    if (!controller || !ownerRef.current) return;
    // Publish callbacks only after commit; stable wrappers must not expose an
    // abandoned concurrent render's closures to navigation or save guards.
    latest.current = chrome;
    const { documentContent, history, currentPageAction, referenceTargets, backlinks, ...shell } = chrome;
    const stable: Record<string, unknown> = { ...shell, hasDocumentContent: documentContent !== undefined };
    for (const [key, value] of Object.entries(shell)) {
      if (typeof value !== 'function' || key === 'sidebarContext') continue;
      let callback = callbacks.current.get(key);
      if (!callback) {
        callback = (...args) => {
          const handler = (latest.current as Record<string, unknown>)[key];
          return typeof handler === 'function' ? handler(...args) : undefined;
        };
        callbacks.current.set(key, callback);
      }
      stable[key] = callback;
    }
    publishedGenerationRef.current = controller.publish(
      ownerRef.current,
      {
        currentDocumentId: chrome.currentDocumentId,
        documentContent,
        history,
        currentPageAction,
        referenceTargets,
        backlinks,
      },
      stable as ChromeProps,
    );
  });

  useLayoutEffect(() => {
    const owner = ownerRef.current;
    if (!controller || !owner) return;
    return () => {
      controller.unregister(owner, publishedGenerationRef.current);
    };
  }, [controller]);

  if (controller === null) {
    return <WorkspaceShell {...chrome} editor={editor} />;
  }

  return editor;
}
