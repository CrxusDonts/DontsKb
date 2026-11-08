import {
  readInitialShellLayout,
  type ShellLayout,
  shellLayoutReducer,
} from '../../../../src/features/shell/shell-layout-state';

const initial: ShellLayout = { sidebarCollapsed: false, rightPanel: null, mobileDrawerOpen: false };

function storage(values: Record<string, string>): Pick<Storage, 'getItem'> {
  return { getItem: key => values[key] ?? null };
}

describe('shell layout state', () => {
  it('switches between mutually exclusive panels', () => {
    const details = shellLayoutReducer(initial, { type: 'togglePanel', panel: 'details' });
    expect(details).toEqual({ ...initial, rightPanel: 'details' });
    expect(shellLayoutReducer(details, { type: 'togglePanel', panel: 'agent' })).toEqual({
      ...initial,
      rightPanel: 'agent',
    });
  });

  it.each(['details', 'agent'] as const)('closes %s when toggled a second time', panel => {
    expect(shellLayoutReducer({ ...initial, rightPanel: panel }, { type: 'togglePanel', panel })).toEqual(initial);
  });

  it('changes the drawer without changing the sidebar or panel', () => {
    const state: ShellLayout = { ...initial, sidebarCollapsed: true, rightPanel: 'details' };
    expect(shellLayoutReducer(state, { type: 'setDrawer', open: true })).toEqual({
      ...state,
      mobileDrawerOpen: true,
    });
    expect(state).toEqual({ ...initial, sidebarCollapsed: true, rightPanel: 'details' });
  });

  it('toggles the sidebar and closes the panel independently', () => {
    const state: ShellLayout = { sidebarCollapsed: true, rightPanel: 'agent', mobileDrawerOpen: true };
    expect(shellLayoutReducer(state, { type: 'toggleSidebar' })).toEqual({ ...state, sidebarCollapsed: false });
    expect(shellLayoutReducer(state, { type: 'closePanel' })).toEqual({ ...state, rightPanel: null });
  });

  it('restores the supported preferences', () => {
    expect(
      readInitialShellLayout(
        storage({
          'dontskb:shell-sidebar-collapsed': 'true',
          'dontskb:shell-right-panel': 'details',
        }),
      ),
    ).toEqual({ sidebarCollapsed: true, rightPanel: 'details', mobileDrawerOpen: false });
    expect(readInitialShellLayout(storage({ 'dontskb:shell-sidebar-collapsed': 'false' }))).toEqual(initial);
  });

  it.each(['agent', 'invalid', 'null', ''])('does not restore the unsupported panel %s', value => {
    expect(
      readInitialShellLayout(
        storage({
          'dontskb:shell-sidebar-collapsed': 'invalid',
          'dontskb:shell-right-panel': value,
          'dontskb:page-tree-collapsed': 'true',
          'dontskb:context-panel-collapsed': 'false',
        }),
      ),
    ).toEqual(initial);
  });

  it('uses defaults when storage is empty, unavailable or throws', () => {
    expect(readInitialShellLayout(storage({}))).toEqual(initial);
    expect(readInitialShellLayout()).toEqual(initial);
    expect(
      readInitialShellLayout({
        getItem: () => {
          throw new Error('unavailable');
        },
      }),
    ).toEqual(initial);
  });
});
