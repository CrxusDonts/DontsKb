import { createContext, type Dispatch, type ReactNode, type SetStateAction, useContext, useLayoutEffect, useState } from 'react';

import { WorkspaceShell, type WorkspaceShellProps } from './workspace-shell';

type ChromeProps = Omit<WorkspaceShellProps, 'editor'>;
const WorkspaceChrome = createContext<Dispatch<SetStateAction<ChromeProps>> | null>(null);

/** The document controller can remount without replacing the workspace chrome. */
export function DocumentWorkspaceHost({ children }: { children: ReactNode }) {
  const [chrome, setChrome] = useState<ChromeProps>({});
  return (
    <WorkspaceChrome.Provider value={setChrome}>
      <WorkspaceShell {...chrome} editor={children} />
    </WorkspaceChrome.Provider>
  );
}

export function WorkspaceContent({ editor, ...chrome }: WorkspaceShellProps) {
  const setChrome = useContext(WorkspaceChrome);
  useLayoutEffect(() => {
    // Publish before paint. The provider value is stable, so this cannot cause
    // the document subtree to rerender just because its chrome was updated.
    setChrome?.(chrome);
  });
  return editor;
}
