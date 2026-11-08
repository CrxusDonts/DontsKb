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

it('allows only explicit local Java API port 8080 for development', async () => {
  const transport = createDesktopTransport('http://localhost:8080', async () => new Response('ok'), true);
  expect(await (await transport('/api/v1/auth/me')).text()).toBe('ok');
  await expect(transport('http://localhost:3000/api/v1/auth/me')).rejects.toThrow('HTTPS');
  await expect(transport('http://other.test:8080/api/v1/auth/me')).rejects.toThrow('HTTPS');
});

it('preserves streaming chunks and cancellation for authenticated Agent SSE on the shared native transport', async () => {
  const controller = new AbortController();
  let push: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(value) {
      push = value;
    },
  });
  const native = vi.fn(async () => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  const transport = createDesktopTransport('https://kb.example', native);
  const response = await transport('/api/v1/agent/conversations/conversation/events?after=4', {
    signal: controller.signal,
    headers: { Authorization: 'Bearer ephemeral' },
  });
  expect(response.body).toBe(body);
  const reader = response.body!.getReader();
  push!.enqueue(new TextEncoder().encode('data: partial\n\n'));
  expect(new TextDecoder().decode((await reader.read()).value)).toContain('partial');
  controller.abort();
  expect((native.mock.calls[0] as unknown as [Request, RequestInit])[1].signal?.aborted).toBe(true);
  await reader.cancel();
});
