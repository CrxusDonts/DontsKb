import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { type ComponentProps, lazy, Suspense } from 'react';
import { useAccountProfile } from '../auth/use-account-profile';
import type { AgentPanel } from '../personal-agent/agent-panel';
import { AccountMenu } from './account-menu';
import type { ShellLayoutAction } from './shell-layout-state';
import { useShellShortcuts } from './use-shell-shortcuts';

const LazyAgentPanel = lazy(() => import('../personal-agent/agent-panel').then(m => ({ default: m.AgentPanel })));

export function ShellAccountMenu(props: {
  onSettings: () => void;
  onOpenTrash: () => void;
  onOpenShortcuts: () => void;
}) {
  const account = useAccountProfile();
  return <AccountMenu displayName={account.data?.username || '我的账户'} {...props} />;
}

export function useWorkspaceShortcuts(options: {
  disabled?: boolean;
  agentPanelEnabled: boolean;
  detailsEnabled?: boolean;
  closeDrawerOnPanelToggle?: boolean;
  dispatch: (action: ShellLayoutAction) => void;
  onSearch: () => void;
  onCreatePage?: (() => void) | undefined;
  onShortcuts: () => void;
  dialogSelector: string;
}) {
  const {
    disabled,
    agentPanelEnabled,
    detailsEnabled,
    closeDrawerOnPanelToggle = true,
    dispatch,
    onSearch,
    onCreatePage,
    onShortcuts,
    dialogSelector,
  } = options;
  const hasModalDialog = () =>
    Array.from(document.querySelectorAll(dialogSelector)).some(
      node => !node.hasAttribute('data-shell-right-panel-sheet'),
    );
  const togglePanel = (panel: 'agent' | 'details') => {
    if (closeDrawerOnPanelToggle) dispatch({ type: 'setDrawer', open: false });
    dispatch({ type: 'togglePanel', panel });
  };
  useShellShortcuts(
    disabled
      ? {}
      : {
          onCommandPalette: onSearch,
          ...(onCreatePage
            ? {
                onCreatePage: () => {
                  if (!hasModalDialog()) onCreatePage();
                },
              }
            : {}),
          onShortcutHelp: () => {
            if (!hasModalDialog()) onShortcuts();
          },
          onToggleSidebar: () => dispatch({ type: 'toggleSidebar' }),
          ...(detailsEnabled
            ? {
                onDetails: () => {
                  if (!hasModalDialog()) togglePanel('details');
                },
              }
            : {}),
          ...(agentPanelEnabled
            ? {
                onAgent: () => {
                  if (!hasModalDialog()) togglePanel('agent');
                },
              }
            : {}),
        },
  );
  return { togglePanel };
}

function AgentPanelSkeleton() {
  return (
    <div
      role="status"
      aria-label="正在载入 Agent 面板"
      aria-busy="true"
      className="flex h-full min-h-0 flex-col bg-transparent p-4"
    >
      <span className="sr-only">正在载入 Agent 面板</span>
      <div className="flex items-center justify-between border-b-[0.5px] border-kb-hairline pb-3">
        <Skeleton className="h-4 w-20 rounded-full" />
        <Skeleton className="size-7 rounded-full bg-kb-well" />
      </div>
      <div className="space-y-4 pt-5">
        <Skeleton className="ml-auto h-10 w-3/4 rounded-kb-tile bg-kb-well" />
        <div className="space-y-2.5">
          <Skeleton className="h-3 w-20 rounded-full bg-kb-well" />
          <Skeleton className="h-3 w-11/12 rounded-full" />
          <Skeleton className="h-3 w-4/5 rounded-full" />
        </div>
      </div>
      <Skeleton className="mt-auto h-24 w-full rounded-kb-tile bg-kb-well/80" />
    </div>
  );
}

export function ShellAgentPanel({ visible, ...props }: ComponentProps<typeof AgentPanel> & { visible: boolean }) {
  if (!visible) return null;
  return (
    <Suspense fallback={<AgentPanelSkeleton />}>
      <LazyAgentPanel {...props} />
    </Suspense>
  );
}
