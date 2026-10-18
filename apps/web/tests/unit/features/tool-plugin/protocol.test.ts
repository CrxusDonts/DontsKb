import { describe, expect, it, vi } from 'vitest';
import { createPluginRequests, parseToolSearch } from '../../../../src/features/tool-plugin/protocol';

describe('DontsTool plugin protocol', () => {
  it('accepts only known modes and public navigation fields', () => {
    expect(
      parseToolSearch({ mode: 'editor', documentId: 'doc', q: 'hello', blockId: 'block', token: 'secret' }),
    ).toEqual({ mode: 'editor', documentId: 'doc', q: 'hello', blockId: 'block' });
    expect(parseToolSearch({ mode: 'bad' })).toEqual({ mode: 'search' });
  });
  it('caps native search results and never returns raw API fields', async () => {
    const request = createPluginRequests({
      authenticated: async () => true,
      search: async () =>
        Array.from({ length: 12 }, (_, i) => ({ id: String(i), title: `Page ${i}`, excerpt: 'text', token: 'secret' })),
      prepareClose: async () => true,
    });
    const result = await request({ type: 'search', query: 'test' });
    expect(result).toEqual({
      authenticated: true,
      items: Array.from({ length: 8 }, (_, i) => ({ id: String(i), title: `Page ${i}`, excerpt: 'text' })),
    });
  });
  it('does not search while signed out and drops an in-flight result after signout', async () => {
    let authenticated = false;
    const search = vi.fn(async () => {
      authenticated = false;
      return [{ id: 'private', title: 'Private' }];
    });
    const request = createPluginRequests({
      authenticated: async () => authenticated,
      search,
      prepareClose: async () => true,
    });
    expect(await request({ type: 'search', query: '' })).toEqual({ authenticated: false, items: [] });
    expect(search).not.toHaveBeenCalled();
    authenticated = true;
    expect(await request({ type: 'search', query: '' })).toEqual({ authenticated: false, items: [] });
  });
  it('waits for departure and preserves vetoes and errors', async () => {
    const request = createPluginRequests({
      authenticated: async () => true,
      search: async () => [],
      prepareClose: async () => false,
    });
    expect(await request({ type: 'prepareClose' })).toEqual({ canClose: false });
    await expect(request({ type: 'tokens' })).rejects.toThrow('Unsupported');
  });
});

it('queues capture text only through the explicit prefill request', async () => {
  const prefill = vi.fn(async () => true);
  const request = createPluginRequests({
    authenticated: async () => true,
    search: async () => [],
    prepareClose: async () => true,
    prefill,
  });
  expect(await request({ type: 'prefillCapture', text: 'selection' })).toEqual({ applied: true });
  expect(prefill).toHaveBeenCalledWith('selection');
});

it('vetoes close if a departure guard throws', async () => {
  const request = createPluginRequests({
    authenticated: async () => true,
    search: async () => [],
    prepareClose: async () => {
      throw new Error('draft storage unavailable');
    },
  });
  expect(await request({ type: 'prepareClose' })).toEqual({ canClose: false });
});

it('passes application quit locks to departure and supports resuming after another window vetoes', async () => {
  const prepareClose = vi.fn(async (_lock?: boolean) => true);
  const resumeInteraction = vi.fn();
  const request = createPluginRequests({
    authenticated: async () => true,
    search: async () => [],
    prepareClose,
    resumeInteraction,
  });
  expect(await request({ type: 'prepareClose', lock: true })).toEqual({ canClose: true });
  expect(prepareClose).toHaveBeenCalledWith(true);
  expect(await request({ type: 'resumeInteraction' })).toEqual({ resumed: true });
  expect(resumeInteraction).toHaveBeenCalledOnce();
});
