import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiagramDialog, DiagramServicesProvider } from '../../../../src/features/diagrams/diagram-node-view';
vi.mock('@dontskb/editor', () => ({ Diagram: {} }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});
describe('diagram save', () => {
  it('keeps old references on failure and retries retained XML and preview together', async () => {
    const upload = vi.fn().mockResolvedValueOnce({ id: 'source-one' }).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ id: 'source-two' }).mockResolvedValueOnce({ id: 'preview-two' });
    const saved = vi.fn(); const pending = vi.fn();
    render(<DiagramServicesProvider value={{ assetApi: { upload }, onPending: pending }}><DiagramDialog blockId="diagram" sourceAssetId={null} onClose={vi.fn()} onSave={saved} /></DiagramServicesProvider>);
    const frame = screen.getByTitle('Draw.io 图表画布') as HTMLIFrameElement;
    await waitFor(() => expect(frame.src).toContain('embed.diagrams.net'));
    const send = (data: object, origin = 'https://embed.diagrams.net') => act(() => { window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data: JSON.stringify(data) })); });
    send({ event: 'save', xml: '<mxGraphModel><root/></mxGraphModel>' }, 'https://evil.test');
    expect(upload).not.toHaveBeenCalled();
    send({ event: 'init' });
    send({ event: 'save', xml: '<mxGraphModel><root/></mxGraphModel>' });
    send({ event: 'export', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' });
    expect(await screen.findByRole('alert')).toHaveTextContent('原图保持不变');
    expect(saved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith({ sourceAssetId: 'source-two', previewAssetId: 'preview-two' }));
    expect(pending).toHaveBeenCalledWith('diagram', true);
    expect(pending).toHaveBeenLastCalledWith('diagram', false);
  });
});
