import { useEffect, useReducer } from 'react';

export type RightPanel = 'details' | 'agent' | null;

export interface ShellLayout {
  sidebarCollapsed: boolean;
  rightPanel: RightPanel;
  mobileDrawerOpen: boolean;
}

export type ShellLayoutAction =
  | { type: 'toggleSidebar' }
  | { type: 'togglePanel'; panel: Exclude<RightPanel, null> }
  | { type: 'closePanel' }
  | { type: 'setDrawer'; open: boolean };

const sidebarKey = 'dontskb:shell-sidebar-collapsed';
const panelKey = 'dontskb:shell-right-panel';

export function shellLayoutReducer(state: ShellLayout, action: ShellLayoutAction): ShellLayout {
  switch (action.type) {
    case 'toggleSidebar':
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed };
    case 'togglePanel':
      return { ...state, rightPanel: state.rightPanel === action.panel ? null : action.panel };
    case 'closePanel':
      return { ...state, rightPanel: null };
    case 'setDrawer':
      return { ...state, mobileDrawerOpen: action.open };
  }
}

export function readInitialShellLayout(storage?: Pick<Storage, 'getItem'>): ShellLayout {
  const defaults: ShellLayout = { sidebarCollapsed: false, rightPanel: null, mobileDrawerOpen: false };
  try {
    const source = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    return {
      sidebarCollapsed: source?.getItem(sidebarKey) === 'true',
      rightPanel: source?.getItem(panelKey) === 'details' ? 'details' : null,
      mobileDrawerOpen: false,
    };
  } catch {
    return defaults;
  }
}

export function useShellLayout(): [ShellLayout, (action: ShellLayoutAction) => void] {
  const [layout, dispatch] = useReducer(shellLayoutReducer, undefined, () => readInitialShellLayout());
  useEffect(() => {
    try {
      window.localStorage.setItem(sidebarKey, String(layout.sidebarCollapsed));
      if (layout.rightPanel === 'details') window.localStorage.setItem(panelKey, 'details');
      else window.localStorage.removeItem(panelKey);
    } catch {
      // 存储受限时仍允许本次会话调整布局。
    }
  }, [layout.sidebarCollapsed, layout.rightPanel]);
  return [layout, dispatch];
}
