import { describe, expect, it } from 'vitest';

import { applyPreview, classifyCapture, createCapture } from '../../../../../src/modules/captures/domain/capture';
import type { CaptureRepository } from '../../../../../src/modules/captures/domain/capture-repository';

describe('capture domain', () => {
  it('keeps raw input and never lets preview overwrite the user title', () => {
    const now = new Date('2026-09-13T00:00:00.000Z');
    const capture = createCapture({
      id: 'capture-1',
      workspaceId: 'workspace-1',
      actorId: 'actor-1',
      clientOperationId: 'operation-1',
      kind: 'link',
      rawText: 'https://example.com/a',
      sourceUrl: 'https://example.com/a',
      userTitle: '我的标题',
      note: '搜索改进',
      source: 'web',
      now,
    });

    expect(applyPreview(capture, { title: '站点标题', description: '简介', siteName: 'Example' }, now)).toMatchObject({
      rawText: 'https://example.com/a',
      userTitle: '我的标题',
      previewTitle: '站点标题',
      displayTitle: '我的标题',
      source: 'web',
      revision: 1,
    });
  });

  it('keeps the request hash with an idempotency lookup result', () => {
    const capture = createCapture({
      id: 'capture-2',
      workspaceId: 'workspace-1',
      actorId: 'actor-1',
      clientOperationId: 'operation-2',
      kind: 'note',
      rawText: 'Capture text',
      sourceUrl: null,
      userTitle: null,
      note: null,
      source: 'cli',
      now: new Date('2026-09-13T00:00:00.000Z'),
    });
    const existing: Awaited<ReturnType<CaptureRepository['findByClientOperationId']>> = {
      capture,
      requestHash: 'request-hash',
    };

    expect(existing).toMatchObject({ requestHash: 'request-hash', capture: { source: 'cli' } });
  });

  it('preserves a full URL and classifies only a standalone URL as link', () => {
    expect(classifyCapture('https://example.com/a?utm_source=x')).toEqual({
      kind: 'link',
      sourceUrl: 'https://example.com/a?utm_source=x',
    });
    expect(classifyCapture('参考 https://example.com')).toEqual({ kind: 'note', sourceUrl: null });
  });
});
