import { describe, expect, it, vi } from 'vitest';
import {
  requireServerSaved,
  operationBlockedMessage,
} from '../../../../src/features/documents/editing/document-operation-policy';

describe('server-backed document operations', () => {
  it.each(['export', 'trash'] as const)('never executes %s with unsafe server state', async operation => {
    for (const status of ['offline', 'storage-error', 'conflict'] as const) {
      const execute = vi.fn();
      const controller = { flush: vi.fn(async () => {}), state: () => ({ status }) };
      await expect(requireServerSaved(controller, operation).then(execute)).rejects.toThrow();
      expect(execute).not.toHaveBeenCalled();
    }
  });
  it('flushes before permitting the operation', async () => {
    let status: 'dirty' | 'saved' = 'dirty';
    await requireServerSaved(
      {
        flush: async () => {
          status = 'saved';
        },
        state: () => ({ status }),
      },
      'export',
    );
    expect(status).toBe('saved');
  });
  it('uses explicit operation wording', () => {
    expect(operationBlockedMessage('checking-draft', 'trash')).toContain('移入回收站');
    expect(operationBlockedMessage('checking-draft', 'export')).toContain('导出');
  });
});
