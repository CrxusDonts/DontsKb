import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { creationDigest, htmlCreationStore, type HtmlCreation } from '../../src/html-creations.js';
import { resolveLayout } from '../../src/paths.js';

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
});

describe('HTML creation recovery versions', () => {
  it.each([8, 9, 10] as const)('recovers format %s requests without rewriting their retry body', async version => {
    const directory = await mkdtemp(join(tmpdir(), 'dontskb-html-recovery-'));
    directories.push(directory);
    const store = htmlCreationStore(resolveLayout(directory), 'test');
    const request = {
      operationId: '00000000-0000-4000-8000-000000000001',
      title: 'HTML',
      contentSchemaVersion: version,
      content: {
        type: 'doc' as const,
        content: [
          {
            type: 'htmlEmbed',
            attrs: {
              blockId: 'html',
              assetId: '00000000-0000-4000-8000-000000000002',
              filename: 'chart.html',
              mimeType: 'text/html',
              size: 200,
              title: '图表',
              caption: null,
              height: 420,
              externalResources: false,
              ...(version >= 9 ? { widthPercent: 60, alignment: 'center' } : {}),
              ...(version >= 10 ? { blockHeight: 640 } : {}),
            },
          },
        ],
      },
    };
    const record: HtmlCreation = {
      version: 1,
      baseUrl: 'http://localhost',
      identity: { userId: 'test-user', workspaceId: 'test-workspace' },
      request,
      digest: creationDigest(request),
      createdAt: new Date().toISOString(),
    };
    await store.save(record);
    expect((await store.read(request.operationId)).request).toEqual(request);
    expect(await store.pending(10)).toHaveLength(1);
  });
});
