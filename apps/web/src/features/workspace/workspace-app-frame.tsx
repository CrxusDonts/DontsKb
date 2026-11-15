import type { ReactNode } from 'react';
import { useState } from 'react';
import { useThemePreference } from '../../app/theme';
import { useAccountId } from '../auth/account-scope';
import { AppShell } from '../shell/app-shell';
import { CommandPalette } from '../shell/command-palette';
import { MobileNav } from '../shell/mobile-nav';
import { ShellAccountMenu, ShellAgentPanel, useWorkspaceShortcuts } from '../shell/shared-shell';
import { shellCommands } from '../shell/shell-commands';
import { useShellLayout } from '../shell/shell-layout-state';
import { Sidebar } from '../shell/sidebar';
import { TopBar } from '../shell/top-bar';

export type WorkspaceArea = 'knowledge' | 'captures' | 'agent' | 'blog' | 'settings';

export function WorkspaceAppFrame(props: {
  active: WorkspaceArea;
  children: ReactNode;
  onNavigate?: ((href: string) => void) | undefined;
  settingsHref?: string | undefined;
  embedded?: boolean;
  navigationDisabled?: boolean;
}) {
  if (props.embedded) return props.children;
  return <StandaloneFrame {...props} />;
}

function StandaloneFrame({
  active,
  children,
  onNavigate,
  settingsHref = '/settings',
  navigationDisabled = false,
}: Parameters<typeof WorkspaceAppFrame>[0]) {
  const [layout, dispatch] = useShellLayout();
  const workspaceId = useAccountId();
  const [theme, changeTheme] = useThemePreference();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const utilityHref = (section: 'trash' | 'shortcuts') => {
    const current = new URL(window.location.href);
    const query = new URLSearchParams({ section });
    const returnTo = current.pathname === '/settings' ? current.searchParams.get('returnTo') : current.pathname;
    if (returnTo) query.set('returnTo', returnTo);
    return '/settings?' + query.toString();
  };
  const navigate = (href: string) => {
    if (navigationDisabled) return;
    if (onNavigate) onNavigate(href);
    else window.location.assign(href);
    dispatch({ type: 'setDrawer', open: false });
  };
  useWorkspaceShortcuts({
    closeDrawerOnPanelToggle: false,
    disabled: navigationDisabled,
    agentPanelEnabled: active !== 'settings',
    dispatch,
    onSearch: () => setSearchOpen(true),
    onShortcuts: () => navigate(utilityHref('shortcuts')),
    dialogSelector: '[aria-modal="true"], dialog[open]',
  });
  const commands = shellCommands({
    settingsHref,
    theme,
    changeTheme,
    navigate,
    openTrash: () => navigate(utilityHref('trash')),
    openShortcuts: () => navigate(utilityHref('shortcuts')),
  });
  const overlays = (
    <>
      <CommandPalette
        open={searchOpen}
        workspaceId={workspaceId}
        commands={commands}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        onOpenChange={open => {
          setSearchOpen(open);
          if (!open) setSearchQuery('');
        }}
        onOpenDocument={(id, blockId) =>
          navigate('/documents/' + id + (blockId ? '?block=' + encodeURIComponent(blockId) : ''))
        }
        onOpenCapture={id => navigate('/captures/' + id)}
      />
    </>
  );
  return (
    <>
      <AppShell
        rightPanel={
          active !== 'settings' && layout.rightPanel === 'agent' ? (
            <ShellAgentPanel visible onClose={() => dispatch({ type: 'closePanel' })} />
          ) : undefined
        }
        rightPanelLabel="Agent"
        onCloseRightPanel={() => dispatch({ type: 'closePanel' })}
        topBar={
          <div className="md:hidden">
            <TopBar
              title={
                active === 'agent'
                  ? 'Agent'
                  : active === 'blog'
                    ? '博客'
                    : active === 'settings'
                      ? null
                      : active === 'captures'
                        ? '收集箱'
                        : '知识库'
              }
            />
          </div>
        }
        mobileNav={
          <MobileNav
            active={searchOpen ? 'search' : active}
            onNavigate={navigate}
            onSearch={() => {
              if (!navigationDisabled) setSearchOpen(true);
            }}
          />
        }
        overlays={overlays}
        layout={layout}
        dispatch={dispatch}
        navigationDisabled={navigationDisabled}
        sidebar={
          <Sidebar
            active={active}
            onNavigate={navigate}
            onOpenCommandPalette={() => setSearchOpen(true)}
            onToggleCollapsed={() => dispatch({ type: 'toggleSidebar' })}
            context={null}
            account={
              <ShellAccountMenu
                onSettings={() => navigate(settingsHref)}
                onOpenTrash={() => navigate(utilityHref('trash'))}
                onOpenShortcuts={() => navigate(utilityHref('shortcuts'))}
              />
            }
          />
        }
      >
        {children}
      </AppShell>
    </>
  );
}
