import { describe, expect, it, vi } from 'vitest';
import { prepareDocumentDeparture } from '../../../../src/features/documents/document-departure';
import type { SaveState } from '../../../../src/features/documents/save-controller';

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

  it('rechecks edits made while the checkpoint was pending', async () => {
    const options = setup();
    options.checkpoint.mockImplementation(async () => {
      options.controller.hasUnprotectedChanges.mockReturnValue(true);
    });
    expect(await prepareDocumentDeparture(options)).toBe(false);
    expect(options.confirmDiscard).toHaveBeenCalledWith(expect.stringContaining('尚未安全保存'));
  });

  it('does not flush when the user declines cancelling existing uploads', async () => {
    const options = setup();
    options.hasPendingUploads.mockReturnValue(true);
    expect(await prepareDocumentDeparture(options)).toBe(false);
    expect(options.controller.flush).not.toHaveBeenCalled();
  });

  it('checks uploads started during the asynchronous checkpoint', async () => {
    const options = setup();
    options.checkpoint.mockImplementation(async () => {
      options.hasPendingUploads.mockReturnValue(true);
    });
    expect(await prepareDocumentDeparture(options)).toBe(false);
    expect(options.confirmDiscard).toHaveBeenCalledWith(expect.stringContaining('文件尚未完成上传'));
  });

  it('does not ask twice to cancel the same pending uploads', async () => {
    const options = setup();
    options.hasPendingUploads.mockReturnValue(true);
    options.confirmDiscard.mockReturnValue(true);
    expect(await prepareDocumentDeparture(options)).toBe(true);
    expect(options.confirmDiscard).toHaveBeenCalledTimes(1);
  });
});
