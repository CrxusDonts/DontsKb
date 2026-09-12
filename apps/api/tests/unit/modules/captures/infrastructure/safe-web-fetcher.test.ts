import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type SafeTransport,
  SafeWebFetcher,
  type TransportResponse,
} from '../../../../../src/modules/captures/infrastructure/safe-web-fetcher';

const htmlResponse = (body = '<title>Hello</title>'): TransportResponse => ({
  status: 200,
  headers: { 'content-type': 'text/html' },
  body: (async function* () {
    yield Buffer.from(body);
  })(),
  dispose: vi.fn(),
});
const signal = () => new AbortController().signal;
function fixture(response = htmlResponse()) {
  const resolver = vi.fn(async () => ['93.184.216.34']);
  const transport = vi.fn<SafeTransport>(async () => response);
  return { resolver, transport, fetcher: new SafeWebFetcher({ resolver, transport }) };
}
afterEach(() => vi.useRealTimers());
describe('SafeWebFetcher', () => {
  it.each([
    'http://127.0.0.1/a',
    'http://[::1]/a',
    'http://169.254.169.254/latest',
    'http://10.1.2.3',
    'http://172.16.0.1',
    'http://192.168.0.1',
    'http://0.0.0.0',
    'http://224.0.0.1',
    'http://[fc00::1]',
    'http://[fe80::1]',
    'http://[ff02::1]',
    'http://[::]',
    'http://[::ffff:127.0.0.1]',
    'http://2130706433',
    'http://0x7f000001',
    'http://100.64.0.1',
    'http://[2002:7f00:1::]',
    'ftp://public.test',
    'http://user:pass@public.test',
  ])('blocks %s before connecting', async url => {
    const { fetcher, transport } = fixture();
    await expect(fetcher.fetchHtml(url, signal())).rejects.toMatchObject({ code: 'blocked_target' });
    expect(transport).not.toHaveBeenCalled();
  });
  it('rejects mixed public/private DNS answers without connecting', async () => {
    const { fetcher, resolver, transport } = fixture();
    resolver.mockResolvedValue(['93.184.216.34', '::ffff:10.0.0.1']);
    await expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({ code: 'blocked_target' });
    expect(transport).not.toHaveBeenCalled();
  });
  it('pins the validated address while preserving hostname and TLS servername and safe headers', async () => {
    const { fetcher, transport, resolver } = fixture();
    expect(await fetcher.fetchHtml('https://public.test/path#fragment', signal())).toEqual({
      html: '<title>Hello</title>',
      url: 'https://public.test/path',
    });
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      expect.objectContaining({
        address: '93.184.216.34',
        hostname: 'public.test',
        servername: 'public.test',
        headers: {
          accept: 'text/html, application/xhtml+xml',
          'accept-encoding': 'identity',
          'user-agent': 'DontsKb-Preview/1.0',
        },
      }),
    );
  });
  it('validates each redirect and disposes its body before the next connection', async () => {
    const response = { ...htmlResponse(), status: 302, headers: { location: 'http://127.0.0.1/private' } };
    const { fetcher, transport } = fixture(response);
    await expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({ code: 'blocked_target' });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(response.dispose).toHaveBeenCalled();
  });
  it('resolves the hostname again on a same-host redirect and rejects rebinding', async () => {
    const { fetcher, resolver, transport } = fixture({
      ...htmlResponse(),
      status: 302,
      headers: { location: '/next' },
    });
    resolver.mockResolvedValueOnce(['93.184.216.34']).mockResolvedValueOnce(['127.0.0.1']);
    await expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({ code: 'blocked_target' });
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it('allows five redirects but rejects the sixth', async () => {
    const { fetcher, transport } = fixture({ ...htmlResponse(), status: 302, headers: { location: '/next' } });
    await expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({
      code: 'too_many_redirects',
    });
    expect(transport).toHaveBeenCalledTimes(6);
  });
  it.each([
    [404, 'http_4xx'],
    [503, 'http_5xx'],
  ])('classifies HTTP %s', async (status, code) => {
    const { fetcher } = fixture({ ...htmlResponse(), status: Number(status) });
    await expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({ code });
  });
  it.each([{ 'content-type': 'application/json' }, { 'content-type': 'text/html', 'content-encoding': 'gzip' }])(
    'rejects non HTML or encoded responses',
    async headers => {
      const { fetcher } = fixture({ ...htmlResponse(), headers });
      await expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({ code: 'non_html' });
    },
  );
  it('accepts exactly 2 MiB and rejects the next byte even without Content-Length', async () => {
    const { fetcher, transport } = fixture(htmlResponse('x'.repeat(2 * 1024 * 1024)));
    expect((await fetcher.fetchHtml('https://public.test', signal())).html.length).toBe(2097152);
    const response = htmlResponse('x'.repeat(2097153));
    transport.mockResolvedValue(response);
    await expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({ code: 'too_large' });
    expect(response.dispose).toHaveBeenCalled();
  });
  it('bounds slow DNS with the total deadline', async () => {
    vi.useFakeTimers();
    const { fetcher, resolver, transport } = fixture();
    resolver.mockImplementation(() => new Promise(() => {}));
    const outcome = expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({
      code: 'network_error',
    });
    await vi.advanceTimersByTimeAsync(15000);
    await outcome;
    expect(transport).not.toHaveBeenCalled();
  });
  it('propagates caller cancellation during DNS', async () => {
    const { fetcher, resolver } = fixture();
    resolver.mockImplementation(() => new Promise(() => {}));
    const controller = new AbortController();
    const outcome = expect(fetcher.fetchHtml('https://public.test', controller.signal)).rejects.toBeDefined();
    controller.abort();
    await outcome;
  });
});

it('uses the pinned address on a real socket without resolving the unresolvable hostname', async () => {
  const { createServer } = await import('node:http');
  const { nodeSafeTransport } = await import('../../../../../src/modules/captures/infrastructure/safe-web-fetcher');
  let received: Record<string, string | string[] | undefined> = {};
  const server = createServer((request, response) => {
    received = request.headers;
    response.setHeader('Content-Type', 'text/html');
    response.end('local fixture');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  try {
    const response = await nodeSafeTransport({
      url: new URL(`http://unresolvable.invalid:${address.port}/`),
      address: '127.0.0.1',
      hostname: 'unresolvable.invalid',
      servername: 'unresolvable.invalid',
      headers: { accept: 'text/html', 'accept-encoding': 'identity', 'user-agent': 'DontsKb-Preview/1.0' },
      signal: signal(),
      connectTimeoutMs: 3000,
    });
    const chunks: Uint8Array[] = [];
    for await (const chunk of response.body) chunks.push(chunk);
    response.dispose();
    expect(Buffer.concat(chunks).toString()).toBe('local fixture');
    expect(received.host).toBe(`unresolvable.invalid:${address.port}`);
    for (const header of ['cookie', 'authorization', 'referer']) expect(received[header]).toBeUndefined();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
  }
});

it('bounds stalled response bodies and disposes them on timeout', async () => {
  vi.useFakeTimers();
  const response = htmlResponse();
  response.body = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) };
  const { fetcher } = fixture(response);
  const outcome = expect(fetcher.fetchHtml('https://public.test', signal())).rejects.toMatchObject({
    code: 'network_error',
  });
  await vi.advanceTimersByTimeAsync(15000);
  await outcome;
  expect(response.dispose).toHaveBeenCalled();
});

it('sends original TLS SNI on the pinned socket and times out an unfinished handshake', async () => {
  const { createServer } = await import('node:net');
  const { nodeSafeTransport } = await import('../../../../../src/modules/captures/infrastructure/safe-web-fetcher');
  let finishHello: (hello: Buffer) => void = () => {};
  const hello = new Promise<Buffer>(resolve => {
    finishHello = resolve;
  });
  const sockets = new Set<import('node:net').Socket>();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let received = Buffer.alloc(0);
    socket.on('data', chunk => {
      received = Buffer.concat([received, typeof chunk === 'string' ? Buffer.from(chunk) : chunk]);
      if (received.length >= 5 && received.length >= 5 + received.readUInt16BE(3)) finishHello(received);
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  try {
    vi.useFakeTimers();
    const outcome = expect(
      nodeSafeTransport({
        url: new URL(`https://unresolvable.invalid:${address.port}/`),
        address: '127.0.0.1',
        hostname: 'unresolvable.invalid',
        servername: 'unresolvable.invalid',
        headers: {},
        signal: signal(),
        connectTimeoutMs: 3000,
      }),
    ).rejects.toMatchObject({ code: 'network_error' });
    expect((await hello).includes(Buffer.from('unresolvable.invalid'))).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    await outcome;
  } finally {
    vi.useRealTimers();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
  }
});
