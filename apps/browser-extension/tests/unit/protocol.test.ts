import { expect, it } from 'vitest';
import { CaptureQueue } from '../../src/capture-queue';
import { toCaptureInput } from '../../src/page-metadata';
import { ExtensionSessionStore } from '../../src/session-store';
import { area, locks } from '../support/storage';

it('does not adopt legacy extension sessions or queued requests into the Java account', async () => {
  const local = area();
  local.data.session = { version: 1, origin: 'https://kb.example', state: 'active', refreshToken: 'legacy-sensitive' };
  local.data.captureQueue = { version: 1, epoch: 0, jobs: [{ id: 'legacy-job' }] };
  const store = new ExtensionSessionStore(local, area(), locks());
  expect(await store.read()).toBeNull();
  const queue = new CaptureQueue(local, locks());
  expect(await queue.pendingCount()).toBe(0);
  expect(local.data.session).toMatchObject({ refreshToken: 'legacy-sensitive' });
  expect(local.data.captureQueue).toMatchObject({ jobs: [{ id: 'legacy-job' }] });
});

it('assembles v2 clientSnapshot with entry/tags and never sends removed v1 fields', () => {
  const value = toCaptureInput(
    {
      url: 'https://example.com/article',
      title: '真实页面标题',
      description: '摘要',
      siteName: '站点',
      author: '作者',
      coverImageUrl: 'https://example.com/cover.png',
      readableMarkdown: '# 真实页面标题\n\n正文段落',
      selection: '摘录',
    },
    { entry: '追记', tags: ['标签A'] },
    crypto.randomUUID(),
  );
  expect(value).toMatchObject({
    rawText: '摘录',
    sourceUrl: 'https://example.com/article',
    entry: '追记',
    tags: ['标签A'],
    clientSnapshot: {
      title: '真实页面标题',
      description: '摘要',
      siteName: '站点',
      author: '作者',
      coverImageUrl: 'https://example.com/cover.png',
      readableMarkdown: '# 真实页面标题\n\n正文段落',
    },
  });
  for (const retired of ['source', 'note', 'userTitle', 'browserPreview']) {
    expect(value).not.toHaveProperty(retired);
  }
});
