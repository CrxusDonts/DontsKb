import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MindMapCanvasController, MountMindMapOptions } from '@dontskb/editor/browser/mindmap-adapter';
import { RichBlockView } from '../../../../src/features/rich-blocks';

let latestOptions: MountMindMapOptions | null = null;
const mockController: MindMapCanvasController = {
  updateData: vi.fn(),
  updateTheme: vi.fn(),
  setEditable: vi.fn(),
  setLayout: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  resetZoom: vi.fn(),
  fit: vi.fn(),
  getScale: () => 1,
  addChildToSelected: vi.fn().mockResolvedValue(undefined),
  addSiblingToSelected: vi.fn().mockResolvedValue(undefined),
  beginEditSelected: vi.fn().mockResolvedValue(undefined),
  removeSelected: vi.fn().mockResolvedValue(undefined),
  updateSelectedNote: vi.fn(),
  getSelectedNode: () => null,
  destroy: vi.fn(),
};

vi.mock('../../../../src/features/rich-blocks/mindmap-loader', () => ({
  loadMindMapAdapter: vi.fn(async () => {
    const real = await import('@dontskb/editor/browser/mindmap-adapter');
    return {
      ...real,
      mountMindMapCanvas: vi.fn(async (_container: HTMLElement, options: MountMindMapOptions) => {
        latestOptions = options;
        return mockController;
      }),
    };
  }),
}));

describe('RichBlockView dontskb-mindmap', () => {
  it('renders streaming loading state until first valid node arrives, then mounts canvas progressively', async () => {
    const { rerender } = render(<RichBlockView language="dontskb-mindmap" source={'---\nlayout: bo'} streaming />);
    expect(screen.getByRole('status')).toHaveTextContent('正在生成思维导图内容…');

    rerender(<RichBlockView language="dontskb-mindmap" source={'# 技术复盘\n## 背景\n- '} streaming />);
    expect(await screen.findByTestId('mindmap-canvas')).toBeVisible();
    await waitFor(() => {
      expect(latestOptions?.data.root.text).toBe('技术复盘');
      expect(latestOptions?.data.nodeCount).toBe(2);
    });
  });

  it('shows strict line-numbered error and preserves raw source on unrecognized plain line', () => {
    render(<RichBlockView language="dontskb-mindmap" source={'# 主题\n未带符号的普通行'} />);
    expect(screen.getByText(/第 2 行/)).toBeVisible();
    expect(screen.getByText(/未带符号的普通行/)).toBeVisible();
  });

  it('displays read-only note bar when a node with note is selected and edits note in editable mode', async () => {
    const onChange = vi.fn();
    render(
      <RichBlockView
        language="dontskb-mindmap"
        source={'# 主题\n## 背景\n> 补充监控数据'}
        editable
        onMindMapChange={onChange}
      />,
    );
    await screen.findByTestId('mindmap-canvas');
    act(() => {
      latestOptions?.onSelectNode?.({ id: '0', text: '背景', note: '补充监控数据', isRoot: false });
    });

    const input = await screen.findByRole('textbox', { name: '节点备注' });
    expect(input).toHaveValue('补充监控数据');
    await userEvent.clear(input);
    await userEvent.type(input, '新的备注说明');
    await userEvent.tab();
    expect(mockController.updateSelectedNote).toHaveBeenCalledWith('新的备注说明');
  });
});
