import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CaptureOperationConflictError,
  CaptureService,
} from '../../../../../src/modules/captures/application/capture-service';
import { testActor as actor } from '../../../../support/http-testing';
import { InMemoryCaptureStore } from '../../../../support/in-memory-capture-store';

describe('CaptureService', () => {
  let repository: InMemoryCaptureStore;
  let service: CaptureService;
  beforeEach(() => {
    repository = new InMemoryCaptureStore(actor);
    service = new CaptureService(repository);
  });
  const input = { clientOperationId: randomUUID(), rawText: 'https://example.com/a', source: 'web' as const };
  it('returns the original receipt for an identical operation retry', async () => {
    const first = await service.create(actor, input);
    expect(await service.create(actor, input)).toEqual(first);
    expect(repository.records.size).toBe(1);
  });
  it('rejects reuse of an operation id with different content', async () => {
    await service.create(actor, input);
    await expect(service.create(actor, { ...input, rawText: 'different' })).rejects.toThrow(
      CaptureOperationConflictError,
    );
  });
});

describe('capture validation and lifecycle', () => {
  let repository: InMemoryCaptureStore;
  let service: CaptureService;
  beforeEach(() => {
    repository = new InMemoryCaptureStore(actor);
    service = new CaptureService(repository);
  });
  const input = () => ({ clientOperationId: randomUUID(), rawText: 'hello', source: 'web' as const });
  it('canonicalizes request keys and empty optional fields for retry', async () => {
    const request = input();
    const first = await service.create(actor, request);
    const retry = await service.create(actor, {
      source: request.source,
      rawText: request.rawText,
      clientOperationId: request.clientOperationId,
      assetIds: [],
    });
    expect(retry).toEqual(first);
    expect(first).toMatchObject({ revision: 1, previewStatus: 'ready', duplicateUrl: false });
  });
  it.each([
    { rawText: '😀'.repeat(20001) },
    { userTitle: '😀'.repeat(301) },
    { note: 'a'.repeat(10001) },
    { sourceUrl: 'file:///private/a' },
    { sourceUrl: 'https://example.test/' + 'a'.repeat(4096) },
    { assetIds: Array.from({ length: 21 }, () => randomUUID()) },
    { clientOperationId: 'invalid' },
    { browserPreview: { title: 'a'.repeat(301) } },
    { source: 'unknown' },
    { rawText: '' },
  ])('rejects invalid create input case %#', async fields => {
    await expect(service.create(actor, { ...input(), ...fields } as never)).rejects.toThrow();
    expect(repository.records.size).toBe(0);
  });
  it('finds original Chinese punctuation with an identical literal query', async () => {
    const receipt = await service.create(actor, { ...input(), rawText: '进度：完成' });
    const page = await service.list(actor, { query: '  进度：完成  ' });
    expect(page.items.map(capture => capture.id)).toEqual([receipt.captureId]);
  });
  it('counts Unicode code points and preserves raw text exactly', async () => {
    const rawText = '😀'.repeat(20000);
    const receipt = await service.create(actor, { ...input(), rawText });
    expect((await service.get(actor, receipt.captureId)).rawText).toBe(rawText);
  });
  it('classifies links, quotes and image-only captures without erasing user content', async () => {
    for (const [fields, kind] of [
      [{ rawText: 'https://example.test' }, 'link'],
      [{ rawText: 'quote', sourceUrl: 'https://example.test' }, 'quote'],
      [{ rawText: '', assetIds: [randomUUID()] }, 'image'],
    ] as const) {
      const receipt = await service.create(actor, { ...input(), ...fields });
      expect((await service.get(actor, receipt.captureId)).kind).toBe(kind);
    }
  });
  it('preserves creation receipt after update and trash/restore', async () => {
    const request = input();
    const first = await service.create(actor, request);
    const updated = await service.update(actor, first.captureId, { baseRevision: 1, userTitle: 'Updated' });
    expect(updated.revision).toBe(2);
    await expect(service.update(actor, first.captureId, { baseRevision: 1, note: 'stale' })).rejects.toThrow();
    await service.trash(actor, first.captureId, 2);
    expect((await service.get(actor, first.captureId)).trashedAt).not.toBeNull();
    await service.restore(actor, first.captureId, 3);
    expect((await service.get(actor, first.captureId)).revision).toBe(4);
    expect(await service.create(actor, request)).toEqual(first);
  });
  it('binds the pagination cursor to actor and all filters', async () => {
    await service.create(actor, input());
    await service.create(actor, input());
    const first = await service.list(actor, { limit: 1 });
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await service.list(actor, { cursor: first.nextCursor!, limit: 1 });
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    for (const filters of [
      { unorganized: true },
      { trashed: true },
      { kind: 'link' },
      { source: 'cli' },
      { query: 'changed' },
    ]) {
      await expect(service.list(actor, { ...filters, cursor: first.nextCursor! } as never)).rejects.toThrow();
    }
    await expect(service.list(actor, { limit: 51 })).rejects.toThrow();
    await expect(service.list(actor, { cursor: 'not-a-cursor' })).rejects.toThrow();
  });
  it('passes the whole-collection organization filter to storage and returns authoritative counts', async () => {
    const receipt = await service.create(actor, input());
    const capture = repository.records.get(receipt.captureId)!.capture;
    const list = vi.spyOn(repository, 'list').mockResolvedValue([
      {
        ...capture,
        organization: { linkedDocumentCount: 0, generatedDocumentCount: 0, trashedDocumentCount: 1 },
        assetIds: [],
      },
    ]);
    const page = await service.list(actor, { unorganized: true, limit: 1 } as never);
    expect(list).toHaveBeenCalledWith(actor, expect.objectContaining({ unorganized: true, limit: 2 }));
    expect(page.items[0]).toMatchObject({
      organization: { linkedDocumentCount: 0, generatedDocumentCount: 0, trashedDocumentCount: 1 },
    });
  });
  it('denies nonmembers before every operation', async () => {
    const other = { ...actor, userId: randomUUID() as never };
    await expect(service.create(other, input())).rejects.toThrow();
    await expect(service.list(other, {})).rejects.toThrow();
    await expect(service.get(other, randomUUID())).rejects.toThrow();
    await expect(service.update(other, randomUUID(), { baseRevision: 1, note: 'x' })).rejects.toThrow();
    await expect(service.trash(other, randomUUID(), 1)).rejects.toThrow();
    await expect(service.restore(other, randomUUID(), 1)).rejects.toThrow();
  });
});
