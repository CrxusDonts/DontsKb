import { useEffect, useReducer } from 'react';
import { clamp } from '../../ui/format-utils';

export type RightPanel = 'details' | 'agent' | null;

export interface ShellLayout {
  sidebarCollapsed: boolean;
  rightPanel: RightPanel;
  mobileDrawerOpen: boolean;
  focusMode?: boolean;
}

export type ShellLayoutAction =
  | { type: 'toggleSidebar' }
  | { type: 'togglePanel'; panel: Exclude<RightPanel, null> }
  | { type: 'closePanel' }
  | { type: 'setDrawer'; open: boolean }
  | { type: 'toggleFocusMode' }
  | { type: 'setFocusMode'; active: boolean };

const sidebarKey = 'dontskb:shell-sidebar-collapsed';
const panelKey = 'dontskb:shell-right-panel';
export const rightPanelWidthKey = 'dontskb:shell-right-panel-width';
export const DEFAULT_RIGHT_PANEL_WIDTH = 340;
export const MIN_RIGHT_PANEL_WIDTH = 320;
export const MAX_RIGHT_PANEL_WIDTH = 560;

export function clampRightPanelWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_RIGHT_PANEL_WIDTH;
  return clamp(Math.round(width), MIN_RIGHT_PANEL_WIDTH, MAX_RIGHT_PANEL_WIDTH);
}

export function readInitialRightPanelWidth(storage?: Pick<Storage, 'getItem'>): number {
  try {
    const source = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    const raw = source?.getItem(rightPanelWidthKey);
    if (!raw) return DEFAULT_RIGHT_PANEL_WIDTH;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampRightPanelWidth(parsed) : DEFAULT_RIGHT_PANEL_WIDTH;
  } catch {
    return DEFAULT_RIGHT_PANEL_WIDTH;
  }
}

export function shellLayoutReducer(state: ShellLayout, action: ShellLayoutAction): ShellLayout {
  const focusMode = Boolean(state.focusMode);
  switch (action.type) {
    case 'toggleSidebar':
      if (focusMode) {
        return { ...state, sidebarCollapsed: false, focusMode: false };
      }
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed };
    case 'togglePanel':
      if (focusMode) {
        return { ...state, rightPanel: action.panel, focusMode: false };
      }
      return { ...state, rightPanel: state.rightPanel === action.panel ? null : action.panel };
    case 'closePanel':
      return { ...state, rightPanel: null };
    case 'setDrawer':
      return { ...state, mobileDrawerOpen: action.open };
    case 'toggleFocusMode':
      return {
        ...state,
        focusMode: !focusMode,
        mobileDrawerOpen: !focusMode ? false : state.mobileDrawerOpen,
      };
    case 'setFocusMode':
      if (focusMode === action.active) return state;
      return {
        ...state,
        focusMode: action.active,
        mobileDrawerOpen: action.active ? false : state.mobileDrawerOpen,
      };
  }
}

export function readInitialShellLayout(storage?: Pick<Storage, 'getItem'>): ShellLayout {
  const defaults: ShellLayout = {
    sidebarCollapsed: false,
    rightPanel: null,
    mobileDrawerOpen: false,
    focusMode: false,
  };
  try {
    const source = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    return {
      sidebarCollapsed: source?.getItem(sidebarKey) === 'true',
      rightPanel: source?.getItem(panelKey) === 'details' ? 'details' : null,
      mobileDrawerOpen: false,
      focusMode: false,
    };
  } catch {
    return defaults;
  }
}

export function useShellLayout(): [ShellLayout, (action: ShellLayoutAction) => void] {
  const [layout, dispatch] = useReducer(shellLayoutReducer, undefined, () => readInitialShellLayout());
  useEffect(() => {
    if (layout.focusMode) return;
    try {
      window.localStorage.setItem(sidebarKey, String(layout.sidebarCollapsed));
      if (layout.rightPanel === 'details') window.localStorage.setItem(panelKey, 'details');
      else window.localStorage.removeItem(panelKey);
    } catch {
      // 存储受限时仍允许本次会话调整布局。
    }
  }, [layout.sidebarCollapsed, layout.rightPanel, layout.focusMode]);
  return [layout, dispatch];
}
