import { describe, expect, it } from 'vitest';
import {
  createWorkspacePanelState,
  workspacePanelReducer,
} from '../../../../src/features/workspace/workspace-panel-state';

describe('workspacePanelReducer', () => {
  it('keeps agent and responsive side overlays mutually exclusive', () => {
    const withContext = workspacePanelReducer(createWorkspacePanelState(false), {
      type: 'context/open',
      viewport: 'medium',
    });
    expect(withContext.mediumContextOpen).toBe(true);

    const withAgent = workspacePanelReducer(withContext, { type: 'agent/open' });
    expect(withAgent).toMatchObject({ agentOpen: true, agentMounted: true, mediumContextOpen: false });

    const withPages = workspacePanelReducer(withAgent, { type: 'pages/open', viewport: 'narrow' });
    expect(withPages).toMatchObject({ agentOpen: false, mobilePanel: 'pages' });
  });

  it('mounts lazy surfaces once while their visibility changes independently', () => {
    const opened = workspacePanelReducer(createWorkspacePanelState(false), { type: 'search/open' });
    const closed = workspacePanelReducer(opened, { type: 'search/close' });
    expect(closed).toMatchObject({ searchMounted: true, searchOpen: false });
  });

  it('clears document-scoped overlays when navigation changes', () => {
    const outline = workspacePanelReducer(createWorkspacePanelState(false), { type: 'outline/toggle' });
    expect(workspacePanelReducer(outline, { type: 'document/change' })).toMatchObject({
      outlineFloating: false,
      mobilePanel: null,
    });
  });
});
