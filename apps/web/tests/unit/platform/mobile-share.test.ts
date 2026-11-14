// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { CaptureAssetRejectedError } from '../../../src/features/captures/capture-api';
import { type MobileShare, submitMobileShare } from '../../../src/features/captures/composing/mobile-share';

function fixture() {
  const share: MobileShare = {
    id: 'share-operation',
    text: 'https://example.test/article',
    title: '',
    owner: null,
    origin: null,
    receivedAt: 1,
    files: [],
    submission: null,
  };
  const checkpoints: unknown[] = [];
  const deps = {
    owner: 'user:workspace',
    isCurrent: () => true,
    persist: vi.fn(async (_id: string, _owner: string, checkpoint: unknown) => {
      checkpoints.push(checkpoint);
    }),
    readFile: vi.fn(),
    upload: vi.fn(),
    create: vi.fn(async () => ({ captureId: 'capture' })),
    complete: vi.fn(async () => {}),
  };
  return { share, deps, checkpoints };
}

it('persists the exact idempotent request before creating and clears only after a receipt', async () => {
  const { share, deps, checkpoints } = fixture();
  deps.create.mockImplementation(async () => {
    expect(checkpoints.length).toBeGreaterThan(0);
    expect(deps.complete).not.toHaveBeenCalled();
    return { captureId: 'capture' };
  });
  expect(await submitMobileShare(share, deps)).toBe('capture');
  expect(deps.create).toHaveBeenCalledWith(
    expect.objectContaining({ clientOperationId: share.id, rawText: share.text }),
  );
  expect(deps.complete).toHaveBeenCalledWith(share.id, deps.owner);
});

it('retains an unknown result and retries the exact prior body without reuploading', async () => {
  const { share, deps } = fixture();
  const body = {
    clientOperationId: share.id,
    rawText: 'prior body',
    userTitle: '',
    note: '',
    assetIds: ['asset'],
    source: 'web' as const,
  };
  share.submission = { assets: {}, body };
  deps.create.mockRejectedValue(new Error('connection lost'));
  await expect(submitMobileShare(share, deps)).rejects.toThrow();
  expect(deps.create).toHaveBeenCalledWith(body);
  expect(deps.upload).not.toHaveBeenCalled();
  expect(deps.complete).not.toHaveBeenCalled();
});

it('rejects a different owner before reading or submitting content', async () => {
  const { share, deps } = fixture();
  share.owner = 'other:workspace';
  await expect(submitMobileShare(share, deps)).rejects.toThrow();
  expect(deps.persist).not.toHaveBeenCalled();
  expect(deps.create).not.toHaveBeenCalled();
});

it('stops an operation when the account changes during checkpoint persistence', async () => {
  const { share, deps } = fixture();
  let current = true;
  deps.isCurrent = () => current;
  deps.persist.mockImplementation(async () => {
    current = false;
  });
  await expect(submitMobileShare(share, deps)).rejects.toThrow();
  expect(deps.create).not.toHaveBeenCalled();
  expect(deps.complete).not.toHaveBeenCalled();
});

it('resets expired assets only after an explicit rejected capture receipt', async () => {
  const { share, deps, checkpoints } = fixture();
  share.submission = {
    assets: { image: 'expired-asset' },
    body: {
      clientOperationId: share.id,
      rawText: share.text,
      userTitle: '',
      note: '',
      assetIds: ['expired-asset'],
      source: 'web',
    },
  };
  deps.create.mockRejectedValue(new CaptureAssetRejectedError());
  await expect(submitMobileShare(share, deps)).rejects.toThrow('重新上传');
  expect(checkpoints.at(-1)).toEqual({ assets: {} });
  expect(deps.complete).not.toHaveBeenCalled();
});
