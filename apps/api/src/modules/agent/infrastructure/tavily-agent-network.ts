import { z } from 'zod';
import { resolvePublicEndpoint, safeProviderFetch } from '../../../platform/http/safe-provider-fetch';
import { AgentNetwork } from '../application/network-tools';
async function result(response: Response) {
  if (!response.ok) throw new Error('Web provider failed');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty response');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.length;
      if (length > 1_000_000) throw new Error('Web response too large');
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}
export class TavilyAgentNetwork extends AgentNetwork {
  async search(query: string, config: Parameters<AgentNetwork['search']>[1], signal: AbortSignal) {
    const data = await result(
      await safeProviderFetch('https://api.tavily.com/search', {
        method: 'POST',
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: z.string().min(1).max(400).parse(query),
          search_depth: config.searchDepth,
          max_results: Math.min(config.maxResults, 10),
          include_domains: config.includeDomains,
          exclude_domains: config.excludeDomains,
          include_answer: false,
          include_raw_content: false,
        }),
      }),
    );
    const parsed = z
      .object({ results: z.array(z.object({ title: z.string(), url: z.string(), content: z.string() })) })
      .parse(data);
    return {
      sources: parsed.results.slice(0, 10).map((source, index) => ({
        sourceId: `web-${index + 1}`,
        title: source.title.slice(0, 500),
        url: source.url,
        snippet: source.content.slice(0, 6000),
        fetchedAt: new Date().toISOString(),
        status: 'search_snippet',
      })),
    };
  }
  async extract(url: string, apiKey: string, signal: AbortSignal) {
    await resolvePublicEndpoint(url);
    const data = await result(
      await safeProviderFetch('https://api.tavily.com/extract', {
        method: 'POST',
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: [url], extract_depth: 'basic', format: 'text' }),
      }),
    );
    const parsed = z.object({ results: z.array(z.object({ url: z.string(), raw_content: z.string() })) }).parse(data);
    if (!parsed.results.length) throw new Error('Page extraction failed');
    return {
      sources: parsed.results.map(source => ({
        url: source.url,
        text: source.raw_content.slice(0, /[\uD800-\uDBFF]/u.test(source.raw_content.charAt(39999)) ? 39999 : 40000),
        truncated: source.raw_content.length > 40000,
        fetchedAt: new Date().toISOString(),
        status: 'extracted',
      })),
    };
  }
}
