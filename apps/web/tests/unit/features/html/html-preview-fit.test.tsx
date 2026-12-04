import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HTML_FIT_MESSAGE_TYPE } from '@dontskb/editor/browser/html-embed-fit';
import { AssetContentProvider, createAssetContent } from '../../../../src/features/assets/asset-content';
import { HtmlPreview } from '../../../../src/features/html/html-preview';

const assetContent = createAssetContent({
  access: { load: async () => new Blob([''], { type: 'text/html' }) },
  fetch: vi.fn(),
  createObjectURL: () => 'blob:unused',
  revokeObjectURL: () => {},
  subscribe: () => () => {},
});

describe('HtmlPreview autoHeight fit handshake', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('forwards autoHeight in init message and updates wrapper height from sandbox metrics', async () => {
    const view = render(
      <AssetContentProvider value={assetContent}>
        <HtmlPreview
          source="<!doctype html><html><body><svg viewBox='0 0 920 520'></svg></body></html>"
          externalResources={false}
          title="架构图"
          height={480}
          autoHeight
        />
      </AssetContentProvider>,
    );

    const hostFrame = screen.getByTitle('架构图') as HTMLIFrameElement;
    const wrapper = hostFrame.closest('.html-preview') as HTMLElement;
    expect(wrapper.style.height).toBe('480px');

    const src = hostFrame.getAttribute('src') ?? '';
    const instanceId = src.split('#')[1]!;
    expect(instanceId).toBeTruthy();

    const postMessage = vi.fn();
    Object.defineProperty(hostFrame, 'contentWindow', {
      configurable: true,
      value: { postMessage },
    });

    // Simulate host-ready handshake
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: hostFrame.contentWindow,
          data: { type: 'dontskb-html-host-ready', instanceId },
        }),
      );
    });
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'dontskb-html-init',
        instanceId,
        autoHeight: true,
      }),
      '*',
    );

    // Wrong instanceId is ignored
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: hostFrame.contentWindow,
          data: { type: HTML_FIT_MESSAGE_TYPE, instanceId: 'wrong-id', width: 952, height: 552, scaledHeight: 406 },
        }),
      );
    });
    expect(wrapper.style.height).toBe('480px');

    // Valid metrics resize wrapper cleanly to scaledHeight
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: hostFrame.contentWindow,
          data: { type: HTML_FIT_MESSAGE_TYPE, instanceId, width: 952, height: 552, scaledHeight: 406 },
        }),
      );
    });
    await waitFor(() => expect(wrapper.style.height).toBe('406px'));

    // Source change resets measuredHeight until new metrics arrive
    view.rerender(
      <AssetContentProvider value={assetContent}>
        <HtmlPreview
          source="<!doctype html><html><body><div>updated</div></body></html>"
          externalResources={false}
          title="架构图"
          height={480}
          autoHeight
        />
      </AssetContentProvider>,
    );
    expect((screen.getByTitle('架构图').closest('.html-preview') as HTMLElement).style.height).toBe('480px');
    fireEvent.load(screen.getByTitle('架构图'));
  });
});
