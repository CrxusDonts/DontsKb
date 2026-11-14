import { describe, expect, it } from 'vitest';
import {
  createWorkspacePanelState,
  workspacePanelReducer,
} from '../../../../src/features/workspace/panels/workspace-panel-state';

describe('workspacePanelReducer', () => {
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
