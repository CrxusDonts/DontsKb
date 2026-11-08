import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { KeyboardShortcutsDialog } from '../../ui/keyboard-shortcuts';
import { AccountMenu } from '../shell/account-menu';
import { AppShell } from '../shell/app-shell';
import { Sidebar } from '../shell/sidebar';
import { useShellLayout } from '../shell/shell-layout-state';
import { useShellShortcuts } from '../shell/use-shell-shortcuts';
import { SearchDialog } from '../search/search-dialog';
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
  const overlays = (
    <>
      {searchOpen && (
        <SearchDialog
          open
          onOpen={() => setSearchOpen(true)}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onClose={() => {
            setSearchOpen(false);
            setSearchQuery('');
          }}
          onOpenDocument={(id, blockId) =>
            navigate('/documents/' + id + (blockId ? '?block=' + encodeURIComponent(blockId) : ''))
          }
          onOpenCapture={id => navigate('/captures/' + id)}
        />
      )}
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
                displayName="我的账户"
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
