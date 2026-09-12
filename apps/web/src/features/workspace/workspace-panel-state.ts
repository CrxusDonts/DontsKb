export type MobilePanel = 'pages' | 'context' | null;
export type ResponsiveViewport = 'narrow' | 'medium' | 'wide';

export interface WorkspacePanelState {
  agentOpen: boolean;
  agentMounted: boolean;
  mobilePanel: MobilePanel;
  navigationTab: 'pages' | 'outline';
  outlineFloating: boolean;
  mediumContextOpen: boolean;
  searchMounted: boolean;
  searchOpen: boolean;
}

export type WorkspacePanelAction =
  | { type: 'agent/open' }
  | { type: 'agent/close' }
  | { type: 'pages/open'; viewport: ResponsiveViewport }
  | { type: 'context/open'; viewport: ResponsiveViewport }
  | { type: 'overlay/dismiss' }
  | { type: 'viewport/change'; viewport: ResponsiveViewport }
  | { type: 'document/change' }
  | { type: 'navigation/select'; tab: WorkspacePanelState['navigationTab'] }
  | { type: 'outline/toggle' }
  | { type: 'outline/close' }
  | { type: 'outline/dock'; viewport: ResponsiveViewport }
  | { type: 'search/open' }
  | { type: 'search/close' };

export function createWorkspacePanelState(searchOpen: boolean): WorkspacePanelState {
  return {
    agentOpen: false,
    agentMounted: false,
    mobilePanel: null,
    navigationTab: 'pages',
    outlineFloating: false,
    mediumContextOpen: false,
    searchMounted: searchOpen,
    searchOpen,
  };
}

export function workspacePanelReducer(state: WorkspacePanelState, action: WorkspacePanelAction): WorkspacePanelState {
  switch (action.type) {
    case 'agent/open':
      return {
        ...state,
        agentOpen: true,
        agentMounted: true,
        mobilePanel: null,
        mediumContextOpen: false,
        outlineFloating: false,
      };
    case 'agent/close':
      return { ...state, agentOpen: false };
    case 'pages/open':
      return {
        ...state,
        agentOpen: false,
        mobilePanel: action.viewport === 'narrow' ? 'pages' : null,
        mediumContextOpen: false,
        outlineFloating: false,
      };
    case 'context/open':
      return {
        ...state,
        agentOpen: false,
        mobilePanel: action.viewport === 'narrow' ? 'context' : null,
        mediumContextOpen: action.viewport === 'medium',
        outlineFloating: false,
      };
    case 'overlay/dismiss':
      return { ...state, mobilePanel: null, mediumContextOpen: false };
    case 'viewport/change':
      return {
        ...state,
        mobilePanel: action.viewport === 'narrow' ? state.mobilePanel : null,
        mediumContextOpen: action.viewport === 'medium' ? state.mediumContextOpen : false,
      };
    case 'document/change':
      return { ...state, mobilePanel: null, outlineFloating: false };
    case 'navigation/select':
      return { ...state, navigationTab: action.tab };
    case 'outline/toggle':
      return { ...state, outlineFloating: !state.outlineFloating };
    case 'outline/close':
      return { ...state, outlineFloating: false };
    case 'outline/dock':
      return {
        ...state,
        navigationTab: 'outline',
        outlineFloating: false,
        agentOpen: false,
        mobilePanel: action.viewport === 'narrow' ? 'pages' : null,
      };
    case 'search/open':
      return { ...state, searchMounted: true, searchOpen: true };
    case 'search/close':
      return { ...state, searchOpen: false };
  }
}
