import type { AnyRouter } from '@tanstack/react-router';

type WorkspaceViewTransition = Exclude<AnyRouter['options']['defaultViewTransition'], boolean | undefined>;

function workspacePath(path: string) {
  return path === '/' || /^\/(agent|captures|documents|settings|publishing)(\/|$)/.test(path);
}

export function workspaceViewTransitions(): WorkspaceViewTransition | false {
  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    !globalThis.CSS?.supports?.('selector(:active-view-transition-type(workspace))')
  )
    return false;
  return {
    types: ({ fromLocation, toLocation, pathChanged }) => {
      if (
        !fromLocation ||
        !workspacePath(fromLocation.pathname) ||
        !workspacePath(toLocation.pathname) ||
        globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      )
        return false;
      if (pathChanged) return ['workspace'];
      const from = new URL(fromLocation.href, 'http://workspace.local');
      const to = new URL(toLocation.href, 'http://workspace.local');
      const keys =
        toLocation.pathname === '/agent' ? ['c'] : toLocation.pathname === '/settings' ? ['section', 'tab'] : [];
      return keys.some(key => from.searchParams.get(key) !== to.searchParams.get(key)) ? ['workspace'] : false;
    },
  };
}
