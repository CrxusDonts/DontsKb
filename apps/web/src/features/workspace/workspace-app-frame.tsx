import { IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useRouter } from '@tanstack/react-router';
import { Sparkles } from 'lucide-react';
import { createContext, lazy, type ReactNode, Suspense, useContext, useState } from 'react';
import { documentNavigationTarget } from '../../app/document-navigation';
import { useThemePreference } from '../../app/theme';
import { useAccountId } from '../auth/account-scope';
import { AppShell } from '../shell/app-shell';
import { MobileNav } from '../shell/mobile-nav';
import { ShellAccountMenu, ShellAgentPanel, useWorkspaceShortcuts } from '../shell/shared-shell';
import { shellCommands } from '../shell/shell-commands';
import { useShellLayout } from '../shell/shell-layout-state';
import { Sidebar } from '../shell/sidebar';
import { TopBar } from '../shell/top-bar';

const CommandPalette = lazy(() => import('../shell/command-palette').then(m => ({ default: m.CommandPalette })));

const WorkspaceAgentToggleContext = createContext<{ open: boolean; toggle: () => void } | null>(null);

/** 在 `WorkspaceAppFrame` 内提供一致的 Agent 面板切换按钮 (`⌘J`)。 */
export function WorkspaceAgentTrigger({ className }: { className?: string }) {
  const agent = useContext(WorkspaceAgentToggleContext);
  if (!agent) return null;
  return (
    <TooltipProvider>
      <Tooltip content="Agent" shortcut="⌘J">
        <IconButton
          label="打开 Agent 面板"
          icon={<Sparkles aria-hidden="true" />}
          aria-expanded={agent.open}
          className={cn(agent.open && 'bg-kb-tint text-kb-primary', className)}
          onClick={agent.toggle}
        />
      </Tooltip>
    </TooltipProvider>
  );
}

export type WorkspaceArea = 'knowledge' | 'captures' | 'agent' | 'blog' | 'settings';

export function WorkspaceAppFrame({
  active,
  children,
  onNavigate,
  settingsHref = '/settings',
  navigationDisabled = false,
}: {
  active: WorkspaceArea;
  children: ReactNode;
  onNavigate?: ((href: string) => void) | undefined;
  settingsHref?: string | undefined;
  navigationDisabled?: boolean;
}) {
  const [layout, dispatch] = useShellLayout();
  const router = useRouter({ warn: false });
  const workspaceId = useAccountId();
  const [theme, changeTheme] = useThemePreference();
  const [searchMounted, setSearchMounted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const openSearch = () => {
    setSearchMounted(true);
    setSearchOpen(true);
  };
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
    else if (router) void router.navigate({ href });
    else window.location.assign(href);
    dispatch({ type: 'setDrawer', open: false });
  };
  useWorkspaceShortcuts({
    closeDrawerOnPanelToggle: false,
    disabled: navigationDisabled,
    agentPanelEnabled: active !== 'settings',
    dispatch,
    onSearch: openSearch,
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
  const overlays = searchMounted ? (
    <Suspense fallback={null}>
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
        onOpenDocument={(id, blockId) => {
          if (navigationDisabled) return;
          if (!onNavigate && router) {
            void router.navigate(documentNavigationTarget(id, blockId));
            dispatch({ type: 'setDrawer', open: false });
          } else {
            navigate('/documents/' + encodeURIComponent(id) + (blockId ? '?block=' + encodeURIComponent(blockId) : ''));
          }
        }}
        onOpenCapture={id => navigate('/captures/' + id)}
      />
    </Suspense>
  ) : null;
  return (
    <WorkspaceAgentToggleContext.Provider
      value={
        active === 'settings' || active === 'agent'
          ? null
          : {
              open: layout.rightPanel === 'agent',
              toggle: () => dispatch({ type: 'togglePanel', panel: 'agent' }),
            }
      }
    >
      <AppShell
        rightPanel={
          active !== 'settings' && layout.rightPanel === 'agent' ? (
            <ShellAgentPanel visible onClose={() => dispatch({ type: 'closePanel' })} />
          ) : undefined
        }
        rightPanelLabel="Agent"
        onCloseRightPanel={() => dispatch({ type: 'closePanel' })}
        topBar={
          active === 'settings' ? undefined : (
            <div className="md:hidden">
              <TopBar
                title={
                  active === 'agent'
                    ? 'Agent'
                    : active === 'blog'
                      ? '博客'
                      : active === 'captures'
                        ? '收集箱'
                        : '知识库'
                }
                actions={active === 'blog' ? <WorkspaceAgentTrigger /> : undefined}
              />
            </div>
          )
        }
        mobileNav={
          <MobileNav
            active={searchOpen ? 'search' : active}
            onNavigate={navigate}
            onSearch={() => {
              if (!navigationDisabled) openSearch();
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
            settingsHref={settingsHref}
            onNavigate={navigate}
            onOpenCommandPalette={openSearch}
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
    </WorkspaceAgentToggleContext.Provider>
  );
}
