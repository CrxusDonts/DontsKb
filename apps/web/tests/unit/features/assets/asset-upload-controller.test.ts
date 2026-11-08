import { describe, expect, it, vi } from 'vitest';

import type { AssetApi, AssetMetadata } from '../../../../src/features/assets/asset-api';
import { AssetUploadController } from '../../../../src/features/assets/asset-upload-controller';
import { deferred } from '../../../support/deferred';

const metadata: AssetMetadata = {
  id: '11111111-1111-4111-8111-111111111111',
  filename: 'diagram.png',
  mimeType: 'image/png',
  size: 7,
  sha256: 'asset-sha',
  createdAt: '2026-09-05T00:00:00.000Z',
};

describe('AssetUploadController', () => {
  it('retains a prepared asset id and passes it to the real retry entry', async () => {
    const upload = vi.fn<AssetApi['upload']>(async (_file, _signal, options) => {
      if (!options?.resumeAssetId) {
        await options?.onUploadStarted?.(metadata.id);
        throw new Error('confirmation result unknown');
      }
      expect(options.resumeAssetId).toBe(metadata.id);
      return metadata;
    });
    const controller = new AssetUploadController({ upload });
    const completed = vi.fn();
    const id = controller.start(new File(['diagram'], 'diagram.png'), 'attachment', completed);
    await vi.waitFor(() => expect(controller.get(id)).toMatchObject({ status: 'failed', assetId: metadata.id }));
    controller.retry(id);
    await vi.waitFor(() => expect(completed).toHaveBeenCalledWith(id, metadata));
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('retains a failed file for retry and revokes its preview after success', async () => {
    const first = deferred<AssetMetadata>();
    const second = deferred<AssetMetadata>();
    const upload = vi.fn<AssetApi['upload']>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const urls = {
      createObjectURL: vi.fn(() => 'blob:preview'),
      revokeObjectURL: vi.fn(),
    };
    const controller = new AssetUploadController({ upload }, urls);
    const file = new File(['diagram'], 'diagram.png', { type: 'image/png' });
    const completed = vi.fn();

    const id = controller.start(file, 'image', completed);
    expect(controller.get(id)).toMatchObject({ file, status: 'uploading', previewUrl: 'blob:preview' });

    first.reject(new Error('network down'));
    await vi.waitFor(() => expect(controller.get(id)).toMatchObject({ file, status: 'failed' }));

    expect(controller.retry(id)).toBe(true);
    expect(controller.get(id)).toMatchObject({ file, status: 'uploading' });
    second.resolve(metadata);
    await vi.waitFor(() => expect(completed).toHaveBeenCalledWith(id, metadata));

    expect(controller.get(id)).toBeUndefined();
    expect(urls.createObjectURL).toHaveBeenCalledOnce();
    expect(urls.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });

  it('aborts removal and ignores a late upload completion', async () => {
    const pending = deferred<AssetMetadata>();
    const upload = vi.fn<AssetApi['upload']>(() => pending.promise);
    const urls = {
      createObjectURL: vi.fn(() => 'blob:preview'),
      revokeObjectURL: vi.fn(),
    };
    const controller = new AssetUploadController({ upload }, urls);
    const completed = vi.fn();
    const id = controller.start(new File(['diagram'], 'diagram.png', { type: 'image/png' }), 'image', completed);
    const signal = upload.mock.calls[0]?.[1];

    expect(controller.remove(id)).toBe(true);
    expect(signal?.aborted).toBe(true);
    pending.resolve(metadata);
    await Promise.resolve();
    await Promise.resolve();

    expect(completed).not.toHaveBeenCalled();
    expect(controller.hasUnfinishedUploads()).toBe(false);
    expect(urls.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });
});
