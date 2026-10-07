import { expect, it, vi } from 'vitest';
import { TavilyAgentNetwork } from '../../../../../src/modules/agent/infrastructure/tavily-agent-network';
import { resolvePublicEndpoint, safeProviderFetch } from '../../../../../src/platform/http/safe-provider-fetch';
vi.mock('../../../../../src/platform/http/safe-provider-fetch', () => ({
  resolvePublicEndpoint: vi.fn(),
  safeProviderFetch: vi.fn(),
}));
it('preserves Unicode at the extract limit and truthfully marks the retained prefix', async () => {
  vi.mocked(safeProviderFetch).mockResolvedValue(
    new Response(
      JSON.stringify({ results: [{ url: 'https://example.com', raw_content: 'a'.repeat(39999) + '😀后文' }] }),
    ),
  );
  const result = (await new TavilyAgentNetwork().extract(
    'https://example.com',
    'fixture-key',
    new AbortController().signal,
  )) as { sources: { text: string; truncated: boolean }[] };
  expect(result.sources[0]!.text).toBe('a'.repeat(39999));
  expect(result.sources[0]!.truncated).toBe(true);
  expect(resolvePublicEndpoint).toHaveBeenCalledWith('https://example.com');
});
it('does not treat an HTTP 200 empty extraction as readable source material', async () => {
  vi.mocked(safeProviderFetch).mockResolvedValue(
    new Response(JSON.stringify({ results: [], failed_results: [{ url: 'https://example.com', error: 'blocked' }] })),
  );
  await expect(
    new TavilyAgentNetwork().extract('https://example.com', 'fixture-key', new AbortController().signal),
  ).rejects.toThrow('Page extraction failed');
});
