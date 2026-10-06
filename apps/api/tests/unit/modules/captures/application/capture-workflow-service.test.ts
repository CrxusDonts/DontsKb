import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ActorContext } from '@dontskb/shared';
import { CaptureWorkflowService } from '../../../../../src/modules/captures/application/capture-workflow-service';
import type { CaptureWorkflowPort } from '../../../../../src/modules/captures/application/capture-workflow-port';
const actor = {} as ActorContext;
describe('capture workflow request boundaries', () => {
  it('rejects duplicate, empty, stale-sized revisions and unexpected batch fields before writing', async () => {
    const batch = vi.fn();
    const service = new CaptureWorkflowService({ batch } as unknown as CaptureWorkflowPort);
    const item = { id: randomUUID(), baseRevision: 1 };
    for (const items of [[], [item, item], [{ ...item, baseRevision: 0 }], [{ ...item, baseRevision: 2147483647 }]])
      expect(() => service.batch(actor, { clientOperationId: randomUUID(), action: 'archive', items })).toThrow();
    expect(() =>
      service.batch(actor, {
        clientOperationId: randomUUID(),
        action: 'archive',
        items: [item],
        documentId: randomUUID(),
      }),
    ).toThrow();
    expect(() => service.batch(actor, { clientOperationId: randomUUID(), action: 'link', items: [item] })).toThrow();
    expect(batch).not.toHaveBeenCalled();
  });
  it('passes a normalized, version-bound ordered selection and rejects edited confirm payloads', async () => {
    const mergePreview = vi.fn().mockResolvedValue({});
    const mergeCommit = vi.fn();
    const service = new CaptureWorkflowService({ mergePreview, mergeCommit } as unknown as CaptureWorkflowPort);
    const items = [
      { id: randomUUID(), baseRevision: 2 },
      { id: randomUUID(), baseRevision: 3 },
    ];
    const clientOperationId = randomUUID();
    await service.preview(actor, { clientOperationId, items, title: '  我的整理页  ', parentId: null });
    expect(mergePreview).toHaveBeenCalledWith(actor, { clientOperationId, items, title: '我的整理页', parentId: null });
    expect(() => service.commit(actor, { clientOperationId, digest: 'a'.repeat(64), markdown: '替换内容' })).toThrow();
    expect(mergeCommit).not.toHaveBeenCalled();
  });
});
