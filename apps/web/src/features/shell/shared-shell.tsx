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
    onShortcuts,
    dialogSelector,
  } = options;
  const togglePanel = (panel: 'agent' | 'details') => {
    if (closeDrawerOnPanelToggle) dispatch({ type: 'setDrawer', open: false });
    dispatch({ type: 'togglePanel', panel });
  };
  useShellShortcuts(
    disabled
      ? {}
      : {
          onCommandPalette: onSearch,
          onShortcutHelp: () => {
            if (!document.querySelector(dialogSelector)) onShortcuts();
          },
          onToggleSidebar: () => dispatch({ type: 'toggleSidebar' }),
          ...(detailsEnabled ? { onDetails: () => togglePanel('details') } : {}),
          ...(agentPanelEnabled ? { onAgent: () => togglePanel('agent') } : {}),
        },
  );
  return { togglePanel };
}

export function ShellAgentPanel({ visible, ...props }: ComponentProps<typeof AgentPanel> & { visible: boolean }) {
  if (!visible) return null;
  return (
    <Suspense fallback={null}>
      <LazyAgentPanel {...props} />
    </Suspense>
  );
}
