import { describe, expect, it, vi } from 'vitest';
import { prepareDocumentDeparture } from '../../../../src/features/documents/editing/document-departure';
import type { SaveState } from '../../../../src/features/documents/editing/save-controller';

function setup() {
  return {
    controller: {
      flush: vi.fn(async () => {}),
      state: vi.fn((): SaveState => ({ status: 'saved', revision: 1 })),
      hasUnprotectedChanges: vi.fn(() => false),
    },
    checkpoint: vi.fn(async () => {}),
    hasPendingUploads: vi.fn(() => false),
    confirmDiscard: vi.fn(() => false),
  };
}

describe('document departure policy', () => {
  it('blocks unprotected changes even when flush throws, unless explicitly discarded', async () => {
    const options = setup();
    options.controller.flush.mockRejectedValue(new Error('storage failure'));
    options.controller.hasUnprotectedChanges.mockReturnValue(true);
    expect(await prepareDocumentDeparture(options)).toBe(false);
    expect(options.checkpoint).not.toHaveBeenCalled();
    expect(options.confirmDiscard).toHaveBeenCalledWith(expect.stringContaining('尚未安全保存'));
    options.confirmDiscard.mockReturnValue(true);
    expect(await prepareDocumentDeparture(options)).toBe(true);
  });

  it('allows an offline departure when the draft is durable', async () => {
    const options = setup();
    options.controller.flush.mockRejectedValue(new Error('offline'));
    options.controller.state.mockReturnValue({ status: 'offline', revision: 1 });
    expect(await prepareDocumentDeparture(options)).toBe(true);
    expect(options.confirmDiscard).not.toHaveBeenCalled();
    expect(options.checkpoint).not.toHaveBeenCalled();
  });

  it('does not trap saved content when checkpoint metadata is unavailable', async () => {
    const options = setup();
    options.checkpoint.mockRejectedValue(new Error('unavailable'));
    expect(await prepareDocumentDeparture(options)).toBe(true);
    expect(options.confirmDiscard).not.toHaveBeenCalled();
  });

  it('does not make a saved page switch wait for checkpoint metadata', async () => {
    const options = setup();
    let finishCheckpoint!: () => void;
    options.checkpoint.mockReturnValue(
      new Promise<void>(resolve => {
        finishCheckpoint = resolve;
      }),
    );

    const result = await Promise.race([
      prepareDocumentDeparture(options),
      new Promise<'blocked'>(resolve => setTimeout(() => resolve('blocked'), 0)),
    ]);

    expect(result).toBe(true);
    expect(options.checkpoint).toHaveBeenCalledOnce();
    finishCheckpoint();
  });

  it('can wait for checkpoint metadata before ending the authenticated session', async () => {
    const options = setup();
    let finishCheckpoint!: () => void;
    options.checkpoint.mockReturnValue(
      new Promise<void>(resolve => {
        finishCheckpoint = resolve;
      }),
    );

    const departure = prepareDocumentDeparture({ ...options, waitForCheckpoint: true });
    const pending = await Promise.race([
      departure.then(() => 'finished' as const),
      new Promise<'pending'>(resolve => setTimeout(() => resolve('pending'), 0)),
    ]);

    expect(pending).toBe('pending');
    finishCheckpoint();
    await expect(departure).resolves.toBe(true);
  });

  it('does not flush when the user declines cancelling existing uploads', async () => {
    const options = setup();
    options.hasPendingUploads.mockReturnValue(true);
    expect(await prepareDocumentDeparture(options)).toBe(false);
    expect(options.controller.flush).not.toHaveBeenCalled();
  });

  it('checks uploads started while pending edits are flushed', async () => {
    const options = setup();
    options.controller.flush.mockImplementation(async () => {
      options.hasPendingUploads.mockReturnValue(true);
    });
    expect(await prepareDocumentDeparture(options)).toBe(false);
    expect(options.confirmDiscard).toHaveBeenCalledWith(expect.stringContaining('文件尚未完成上传'));
    expect(options.checkpoint).not.toHaveBeenCalled();
  });

  it('does not ask twice to cancel the same pending uploads', async () => {
    const options = setup();
    options.hasPendingUploads.mockReturnValue(true);
    options.confirmDiscard.mockReturnValue(true);
    expect(await prepareDocumentDeparture(options)).toBe(true);
    expect(options.confirmDiscard).toHaveBeenCalledTimes(1);
  });
});
