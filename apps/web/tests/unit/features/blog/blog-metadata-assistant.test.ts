import type { createApiClient } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { BlogMetadataAssistant } from '../../../../src/features/blog/blog-metadata-assistant';
const input: Parameters<BlogMetadataAssistant['generate']>[0] = {
  documentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  title: '私人标题',
  sourceRevision: 2,
  content: {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: '最新本机草稿' }] }],
  },
};
const settings = {
  defaultModelId: 'm',
  connections: [{ enabled: true, apiKeyConfigured: true, models: [{ id: 'm', enabled: true }] }],
};
function fixture() {
  const GET = vi.fn(async (path: string) => ({
    data: path.endsWith('/settings')
      ? settings
      : {
          runs: [{ id: 'run', status: 'completed' }],
          messages: [
            {
              role: 'assistant',
              runId: 'run',
              text: '{"title":"AI标题","summary":"AI摘要","slug":"ai-title","tags":["写作"]}',
            },
          ],
        },
  }));
  const POST = vi.fn(async (path: string, _options?: { body?: unknown; params?: unknown; signal?: AbortSignal }) => ({
    data: { id: path.endsWith('/conversations') ? 'conversation' : 'run' },
  }));
  return {
    GET,
    POST,
    assistant: new BlogMetadataAssistant({ GET, POST } as unknown as ReturnType<typeof createApiClient>),
  };
}
it('uses the existing configured Agent with the frozen local draft and does not publish or edit the document', async () => {
  const value = fixture();
  const result = await value.assistant.generate(input, new AbortController().signal);
  expect(result.title).toBe('AI标题');
  expect(value.POST).toHaveBeenCalledWith(
    '/api/v1/agent/conversations',
    expect.objectContaining({ body: expect.objectContaining({ purpose: 'blog_metadata' }) }),
  );
  expect(value.POST).toHaveBeenCalledWith(
    '/api/v1/agent/conversations/{id}/messages',
    expect.objectContaining({
      body: expect.objectContaining({
        modelId: 'm',
        contexts: [expect.objectContaining({ kind: 'draft', content: input.content, baseRevision: 2 })],
      }),
    }),
  );
  expect(value.POST.mock.calls.every(([path]) => path.startsWith('/api/v1/agent/'))).toBe(true);
});
it('retries a lost send response with the same conversation and operation', async () => {
  const value = fixture();
  value.POST.mockImplementationOnce(async () => ({ data: { id: 'conversation' } })).mockRejectedValueOnce(
    new Error('lost response'),
  );
  await expect(value.assistant.generate(input, new AbortController().signal)).rejects.toThrow('lost response');
  await value.assistant.generate(input, new AbortController().signal);
  const sends = value.POST.mock.calls.filter(([path]) => path.endsWith('/messages'));
  expect(sends).toHaveLength(2);
  expect(sends[0]?.[1]?.body).toEqual(sends[1]?.[1]?.body);
  expect(sends[0]?.[1]?.params).toEqual(sends[1]?.[1]?.params);
});
it('explains missing AI configuration without creating a run', async () => {
  const value = fixture();
  value.GET.mockResolvedValueOnce({ data: { defaultModelId: null, connections: [] } } as never);
  await expect(value.assistant.generate(input, new AbortController().signal)).rejects.toThrow('设置');
  expect(value.POST).not.toHaveBeenCalled();
});

it('finds and cancels an accepted run after a lost send response', async () => {
  const value = fixture();
  value.POST.mockImplementationOnce(async () => ({ data: { id: 'conversation' } })).mockRejectedValueOnce(
    new Error('lost response'),
  );
  await expect(value.assistant.generate(input, new AbortController().signal)).rejects.toThrow();
  const send = value.POST.mock.calls.find(([path]) => path.endsWith('/messages'))?.[1]?.body as {
    clientOperationId: string;
  };
  value.GET.mockResolvedValueOnce({
    data: { runs: [{ id: 'run', clientOperationId: send.clientOperationId }] },
  } as never);
  await value.assistant.cancel();
  expect(value.assistant.hasPending).toBe(false);
  expect(value.POST).toHaveBeenCalledWith(
    '/api/v1/agent/runs/{id}/cancel',
    expect.objectContaining({ params: { path: { id: 'run' } }, signal: expect.any(AbortSignal) }),
  );
});
