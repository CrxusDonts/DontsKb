import {
  createContext,
  createElement,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createWorkspaceLiveContent, WorkspaceLiveContext } from './workspace-live-content';

import { WorkspaceShell, type WorkspaceShellProps } from './workspace-shell';

type ChromeProps = Omit<WorkspaceShellProps, 'editor'>;
const WorkspaceChrome = createContext<Dispatch<SetStateAction<ChromeProps>> | null>(null);

/** The document controller can remount without replacing the workspace chrome. */
export const DocumentChromeRenderer = createContext<((props: WorkspaceShellProps) => ReactNode) | null>(null);

export function DocumentWorkspaceHost({ children }: { children: ReactNode }) {
  const existingChrome = useContext(WorkspaceChrome);
  const renderChrome = useContext(DocumentChromeRenderer);
  const [chrome, setChrome] = useState<ChromeProps>({});
  const [live] = useState(createWorkspaceLiveContent);
  if (existingChrome !== null) return <>{children}</>;
  return (
    <WorkspaceChrome.Provider value={setChrome}>
      <WorkspaceLiveContext.Provider value={live}>
        {renderChrome ? (
          createElement(renderChrome, { ...chrome, editor: children })
        ) : (
          <WorkspaceShell {...chrome} editor={children} />
        )}
      </WorkspaceLiveContext.Provider>
    </WorkspaceChrome.Provider>
  );
}

export function WorkspaceContent({ editor, ...chrome }: WorkspaceShellProps) {
  const setChrome = useContext(WorkspaceChrome);
  const live = useContext(WorkspaceLiveContext);
  const latest = useRef(chrome);
  const callbacks = useRef(new Map<string, (...args: unknown[]) => unknown>());
  useLayoutEffect(() => {
    // Publish callbacks only after commit; stable wrappers must not expose an
    // abandoned concurrent render's closures to navigation or save guards.
    latest.current = chrome;
    const { documentContent, history, currentPageAction, referenceTargets, backlinks, ...shell } = chrome;
    live?.publish({
      currentDocumentId: chrome.currentDocumentId,
      documentContent,
      history,
      currentPageAction,
      referenceTargets,
      backlinks,
    });
    const stable: Record<string, unknown> = { ...shell, hasDocumentContent: documentContent !== undefined };
    for (const [key, value] of Object.entries(shell)) {
      if (typeof value !== 'function') continue;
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
    setChrome?.(previous =>
      Object.keys(previous).length === Object.keys(stable).length &&
      Object.keys(stable).every(key => Object.is((previous as Record<string, unknown>)[key], stable[key]))
        ? previous
        : (stable as ChromeProps),
    );
  });
  return editor;
}
