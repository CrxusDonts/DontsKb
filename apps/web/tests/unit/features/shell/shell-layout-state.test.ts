import {
  clampRightPanelWidth,
  DEFAULT_RIGHT_PANEL_WIDTH,
  MAX_RIGHT_PANEL_WIDTH,
  MIN_RIGHT_PANEL_WIDTH,
  readInitialRightPanelWidth,
  readInitialShellLayout,
  rightPanelWidthKey,
  type ShellLayout,
  shellLayoutReducer,
} from '../../../../src/features/shell/shell-layout-state';

const initial: ShellLayout = { sidebarCollapsed: false, rightPanel: null, mobileDrawerOpen: false, focusMode: false };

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
    const state: ShellLayout = {
      sidebarCollapsed: true,
      rightPanel: 'agent',
      mobileDrawerOpen: true,
      focusMode: false,
    };
    expect(shellLayoutReducer(state, { type: 'toggleSidebar' })).toEqual({ ...state, sidebarCollapsed: false });
    expect(shellLayoutReducer(state, { type: 'closePanel' })).toEqual({ ...state, rightPanel: null });
  });

  it('toggles focus mode without discarding sidebar or panel preferences and exits on sidebar/panel actions', () => {
    const state: ShellLayout = {
      sidebarCollapsed: false,
      rightPanel: 'details',
      mobileDrawerOpen: true,
      focusMode: false,
    };
    const focused = shellLayoutReducer(state, { type: 'toggleFocusMode' });
    expect(focused).toEqual({
      sidebarCollapsed: false,
      rightPanel: 'details',
      mobileDrawerOpen: false,
      focusMode: true,
    });
    expect(shellLayoutReducer(focused, { type: 'setFocusMode', active: false })).toEqual({
      sidebarCollapsed: false,
      rightPanel: 'details',
      mobileDrawerOpen: false,
      focusMode: false,
    });
    expect(shellLayoutReducer(focused, { type: 'toggleSidebar' })).toEqual({
      sidebarCollapsed: false,
      rightPanel: 'details',
      mobileDrawerOpen: false,
      focusMode: false,
    });
    expect(shellLayoutReducer(focused, { type: 'togglePanel', panel: 'agent' })).toEqual({
      sidebarCollapsed: false,
      rightPanel: 'agent',
      mobileDrawerOpen: false,
      focusMode: false,
    });
  });

  it('clamps and restores right panel width within 320px–560px', () => {
    expect(clampRightPanelWidth(200)).toBe(MIN_RIGHT_PANEL_WIDTH);
    expect(clampRightPanelWidth(700)).toBe(MAX_RIGHT_PANEL_WIDTH);
    expect(clampRightPanelWidth(420.6)).toBe(421);
    expect(clampRightPanelWidth(Number.NaN)).toBe(DEFAULT_RIGHT_PANEL_WIDTH);

    expect(readInitialRightPanelWidth(storage({}))).toBe(DEFAULT_RIGHT_PANEL_WIDTH);
    expect(readInitialRightPanelWidth(storage({ [rightPanelWidthKey]: '440' }))).toBe(440);
    expect(readInitialRightPanelWidth(storage({ [rightPanelWidthKey]: '100' }))).toBe(MIN_RIGHT_PANEL_WIDTH);
    expect(readInitialRightPanelWidth(storage({ [rightPanelWidthKey]: '999' }))).toBe(MAX_RIGHT_PANEL_WIDTH);
    expect(readInitialRightPanelWidth(storage({ [rightPanelWidthKey]: 'bad' }))).toBe(DEFAULT_RIGHT_PANEL_WIDTH);
  });

  it('restores the supported preferences', () => {
    expect(
      readInitialShellLayout(
        storage({
          'dontskb:shell-sidebar-collapsed': 'true',
          'dontskb:shell-right-panel': 'details',
        }),
      ),
    ).toEqual({ sidebarCollapsed: true, rightPanel: 'details', mobileDrawerOpen: false, focusMode: false });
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
