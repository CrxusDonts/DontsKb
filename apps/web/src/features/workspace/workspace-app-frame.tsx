import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { KeyboardShortcutsDialog } from '../../ui/keyboard-shortcuts';
import { AccountMenu } from '../shell/account-menu';
import { AppShell } from '../shell/app-shell';
import { Sidebar } from '../shell/sidebar';
import { useShellLayout } from '../shell/shell-layout-state';
import { useShellShortcuts } from '../shell/use-shell-shortcuts';
import { CommandPalette, type PaletteCommand } from '../shell/command-palette';
import { MobileNav } from '../shell/mobile-nav';
import { useThemePreference } from '../../app/theme';
import { personalAgentEnabled } from '../../app/capabilities';
import { useAccountId } from '../auth/account-scope';
import { useAccountProfile } from '../auth/use-account-profile';
import { TopBar } from '../shell/top-bar';
import { TrashDialog } from '../trash/trash-dialog';

export type WorkspaceArea = 'knowledge' | 'captures' | 'agent' | 'settings';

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
  const account = useAccountProfile();
  const [theme, changeTheme] = useThemePreference();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [trashOpen, setTrashOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const openUtility = (open: () => void) => {
    dialogTrigger.current = document.querySelector<HTMLElement>('[aria-label="账户与设置"]');
    open();
  };
  const restoreFocus = () => requestAnimationFrame(() => dialogTrigger.current?.focus({ preventScroll: true }));
  const navigate = (href: string) => {
    if (navigationDisabled) return;
    if (onNavigate) onNavigate(href);
    else window.location.assign(href);
    dispatch({ type: 'setDrawer', open: false });
  };
  useShellShortcuts(
    navigationDisabled
      ? {}
      : {
          onCommandPalette: () => setSearchOpen(true),
          onToggleSidebar: () => dispatch({ type: 'toggleSidebar' }),
          onShortcutHelp: () => openUtility(() => setShortcutsOpen(true)),
        },
  );
  const commands: PaletteCommand[] = [
    ...[
      { id: 'home', label: '首页', href: '/' },
      { id: 'captures', label: '收集箱', href: '/captures' },
      ...(personalAgentEnabled() ? [{ id: 'agent', label: 'Agent', href: '/agent' }] : []),
      { id: 'settings', label: '设置', href: settingsHref },
    ].map(item => ({ id: item.id, label: item.label, group: '前往' as const, run: () => navigate(item.href) })),
    { id: 'trash', label: '回收站', group: '前往', run: () => openUtility(() => setTrashOpen(true)) },
    ...(
      [
        { value: 'light', label: '浅色' },
        { value: 'dark', label: '暗色' },
        { value: 'system', label: '跟随系统' },
      ] as const
    ).map(item => ({
      id: `theme:${item.value}`,
      label: item.label,
      group: '外观' as const,
      checked: theme === item.value,
      run: () => changeTheme(item.value),
    })),
    {
      id: 'shortcuts',
      label: '键盘快捷键',
      group: '帮助',
      shortcut: '⌘/',
      run: () => openUtility(() => setShortcutsOpen(true)),
    },
  ];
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
      {trashOpen && (
        <TrashDialog
          open
          onClose={() => {
            setTrashOpen(false);
            restoreFocus();
          }}
        />
      )}
      {shortcutsOpen && (
        <KeyboardShortcutsDialog
          onClose={() => {
            setShortcutsOpen(false);
            restoreFocus();
          }}
        />
      )}
    </>
  );
  return (
    <>
      <AppShell
        topBar={
          <div className="md:hidden">
            <TopBar
              title={
                active === 'agent'
                  ? 'Agent'
                  : active === 'settings'
                    ? '设置'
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
              <AccountMenu
                displayName={account.data?.username || '我的账户'}
                onSettings={() => navigate(settingsHref)}
                onOpenTrash={() => openUtility(() => setTrashOpen(true))}
                onOpenShortcuts={() => openUtility(() => setShortcutsOpen(true))}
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
