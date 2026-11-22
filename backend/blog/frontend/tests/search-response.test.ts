import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBlogSearchEnvelope } from '../src/lib/search-response';
import { initializeStaticSearch } from '../src/lib/static-search';

afterEach(() => {
  vi.restoreAllMocks();
});

const validPage = {
  items: [
    {
      id: 'post-1',
      slug: 'hello',
      title: 'Hello',
      summary: 'Summary',
      tags: [],
      pinned: false,
      cover: null,
      publishedAt: '2026-11-22T00:00:00Z',
      updatedAt: '2026-11-22T00:00:00Z',
      readingMinutes: 1,
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
};

describe('parseBlogSearchEnvelope', () => {
  it('accepts only success envelopes with a valid search page matching expectedPage', () => {
    expect(parseBlogSearchEnvelope({ code: 'success', desc: '成功', data: validPage }, 1)).toEqual(validPage);
  });

  it('rejects non-success envelopes even when HTTP status was 200 and data looks shaped', () => {
    for (const bad of [
      { code: 'error', desc: '失败', data: validPage },
      { code: 'rate_limited', desc: '限流', data: null },
      { desc: 'missing code', data: validPage },
      null,
      [],
      'invalid',
      { code: 'success', desc: '成功', data: { ...validPage, page: 2 } },
      { code: 'success', desc: '成功', data: { ...validPage, items: 'not-array' } },
      { code: 'success', desc: '成功', data: { ...validPage, total: -1 } },
      { code: 'success', desc: '成功', data: { ...validPage, pageSize: 0 } },
    ]) {
      expect(() => parseBlogSearchEnvelope(bad, 1)).toThrow('Invalid search response');
    }
  });
});

describe('initializeStaticSearch envelope validation', () => {
  it('surfaces unavailable status when the server returns a non-success envelope on HTTP 200', async () => {
    const statusNode = { textContent: '' };
    const resultsNode = { append: vi.fn() };
    const paginationNode = { append: vi.fn() };
    const inputNode = { value: '' };
    const rootNode = {
      dataset: { staticSearch: 'site-1' },
      querySelector(selector: string) {
        if (selector === 'input') return inputNode;
        if (selector === '[data-search-status]') return statusNode;
        if (selector === '[data-search-results]') return resultsNode;
        if (selector === '[data-search-pagination]') return paginationNode;
        return null;
      },
    };
    const originalDocument = globalThis.document;
    const originalLocation = globalThis.location;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { querySelector: () => rootNode },
    });
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { search: '?q=hello&page=1' },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ code: 'service_unavailable', desc: '失败', data: validPage }),
    );
    try {
      initializeStaticSearch();
      await vi.waitFor(() => expect(statusNode.textContent).toBe('暂时无法搜索，请稍后重试。'));
      expect(resultsNode.append).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
      Object.defineProperty(globalThis, 'location', { configurable: true, value: originalLocation });
    }
  });
});
