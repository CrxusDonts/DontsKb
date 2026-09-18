import { describe, expect, it, vi } from 'vitest';
import { createDesktopTransport } from '../../../src/platform/desktop-transport';

describe('desktop transport', () => {
  it('passes Request cancellation to native transport and prevents redirect following', async () => {
    const native = vi.fn(async () => new Response('ok'));
    const fetch = createDesktopTransport('https://kb.example', native);
    const controller = new AbortController();
    await fetch(
      new Request('https://kb.example/api/v1/documents', {
        signal: controller.signal,
        headers: { Authorization: 'Bearer test' },
      }),
    );
    const [request, init] = native.mock.calls[0] as unknown as [Request, RequestInit & { maxRedirections: number }];
    expect(request.headers.get('Authorization')).toBe('Bearer test');
    expect(init.maxRedirections).toBe(0);
    controller.abort();
    expect(init.signal?.aborted).toBe(true);
  });
  it('strips application credentials from object storage and rejects insecure URLs', async () => {
    const native = vi.fn(async () => new Response('ok'));
    const fetch = createDesktopTransport('https://kb.example', native);
    await fetch('https://assets.example/file', { headers: { Authorization: 'Bearer test', Cookie: 'secret' } });
    const request = (native.mock.calls[0] as unknown as [Request])[0];
    expect(request.headers.has('Authorization')).toBe(false);
    expect(request.headers.has('Cookie')).toBe(false);
    await expect(fetch('http://kb.example/api/v1/documents')).rejects.toThrow('HTTPS');
    await expect(fetch('https://user:secret@kb.example')).rejects.toThrow();
  });
  it('rejects redirect responses before callers consume the body', async () => {
    const fetch = createDesktopTransport('https://kb.example', async () => new Response(null, { status: 302 }));
    await expect(fetch('/api/v1/documents')).rejects.toThrow('重定向');
  });
});
