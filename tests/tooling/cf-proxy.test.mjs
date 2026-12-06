import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { handleRequest, MAX_PROXY_BODY_BYTES } from '../../ops/cf-proxy/src/index.ts';

const VALID_TOKEN = 'test-proxy-auth-token-9f8e7d6c';
const ENV = { PROXY_AUTH_TOKEN: VALID_TOKEN };

function stripJsonComments(text) {
  let result = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        result += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      result += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    result += ch;
  }
  return result;
}

function makeProxyRequest(targetUrl, { method = 'GET', token = VALID_TOKEN, headers = {} } = {}) {
  const url = new URL('https://proxy.ddonts.com/fetch');
  if (targetUrl !== undefined) {
    url.searchParams.set('url', targetUrl);
  }
  const reqHeaders = new Headers(headers);
  if (token !== null && !reqHeaders.has('authorization')) {
    reqHeaders.set('Authorization', `Bearer ${token}`);
  }
  return new Request(url.toString(), { method, headers: reqHeaders });
}

function makeRelayRequest(targetUrl, { method = 'POST', proxyToken = VALID_TOKEN, headers = {}, body } = {}) {
  const url = new URL('https://proxy.ddonts.com/proxy');
  if (targetUrl !== undefined) {
    url.searchParams.set('url', targetUrl);
  }
  const reqHeaders = new Headers(headers);
  if (proxyToken !== null && !reqHeaders.has('x-proxy-authorization')) {
    reqHeaders.set('X-Proxy-Authorization', `Bearer ${proxyToken}`);
  }
  const init = { method, headers: reqHeaders };
  if (body !== undefined) {
    init.body = body;
    if (typeof body !== 'string' && !(body instanceof Uint8Array)) {
      init.duplex = 'half';
    }
  }
  return new Request(url.toString(), init);
}

test('ops/cf-proxy/wrangler.jsonc matches production Worker deployment contract', () => {
  const raw = readFileSync(new URL('../../ops/cf-proxy/wrangler.jsonc', import.meta.url), 'utf8');
  const config = JSON.parse(stripJsonComments(raw));
  assert.equal(config.name, 'dontskb-proxy');
  assert.equal(config.main, './src/index.ts');
  assert.equal(config.compatibility_date, '2026-11-21');
  assert.equal(config.workers_dev, false);
  assert.deepEqual(config.observability, { enabled: true, head_sampling_rate: 1 });
  assert.deepEqual(config.routes, [{ pattern: 'proxy.ddonts.com', custom_domain: true }]);
  assert.equal(config.vars?.PROXY_AUTH_TOKEN, undefined);
  assert.equal(config.vars?.OPENAI_UPSTREAM_ORIGIN, undefined);
});

test('GET and HEAD /health return 200 UP with Cache-Control: no-store without auth', async () => {
  const getRes = await handleRequest(new Request('https://proxy.ddonts.com/health'), {});
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get('cache-control'), 'no-store');
  assert.equal(getRes.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.deepEqual(await getRes.json(), { status: 'UP' });

  const headRes = await handleRequest(new Request('https://proxy.ddonts.com/health', { method: 'HEAD' }), {});
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('cache-control'), 'no-store');
  assert.equal(headRes.body, null);
});

test('rejects unsupported HTTP methods with 405 and unknown paths with 404', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const res = await handleRequest(new Request('https://proxy.ddonts.com/fetch', { method }), ENV);
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }

  const notFound = await handleRequest(new Request('https://proxy.ddonts.com/unknown'), ENV);
  assert.equal(notFound.status, 404);
  assert.equal(notFound.headers.get('cache-control'), 'no-store');
});

test('returns 503 JSON when PROXY_AUTH_TOKEN is unset or blank', async () => {
  let called = false;
  const upstreamFetch = async () => {
    called = true;
    return new Response('ok');
  };

  for (const env of [{}, { PROXY_AUTH_TOKEN: '' }, { PROXY_AUTH_TOKEN: '   \t\n  ' }]) {
    const res = await handleRequest(makeProxyRequest('https://example.com/'), env, upstreamFetch);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    const body = await res.json();
    assert.equal(body.error, 'proxy_not_configured');
  }
  assert.equal(called, false);
});

test('returns 401 JSON when Authorization header is missing, malformed, or wrong', async () => {
  let called = false;
  const upstreamFetch = async () => {
    called = true;
    return new Response('ok');
  };

  const invalidRequests = [
    makeProxyRequest('https://example.com/', { token: null }),
    makeProxyRequest('https://example.com/', { token: null, headers: { Authorization: 'Basic dXNlcjpwYXNz' } }),
    makeProxyRequest('https://example.com/', { token: null, headers: { Authorization: 'Bearer ' } }),
    makeProxyRequest('https://example.com/', { token: `${VALID_TOKEN}-wrong` }),
    makeProxyRequest('https://example.com/', { token: VALID_TOKEN.slice(0, -1) }),
    makeProxyRequest('https://example.com/', { token: `${VALID_TOKEN} extra` }),
  ];

  for (const req of invalidRequests) {
    const res = await handleRequest(req, ENV, upstreamFetch);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('www-authenticate'), 'Bearer');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.equal(body.error, 'unauthorized');
  }
  assert.equal(called, false);
});

test('uses crypto.subtle.timingSafeEqual when provided by the runtime', async () => {
  const original = crypto.subtle.timingSafeEqual;
  let invoked = 0;
  Object.defineProperty(crypto.subtle, 'timingSafeEqual', {
    configurable: true,
    value(a, b) {
      invoked++;
      const left = new Uint8Array(a instanceof ArrayBuffer ? a : a.buffer);
      const right = new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer);
      if (left.length !== right.length) return false;
      let diff = 0;
      for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
      return diff === 0;
    },
  });

  try {
    const okRes = await handleRequest(
      makeProxyRequest('https://example.com/ok'),
      ENV,
      async () => new Response('ok', { status: 200 }),
    );
    assert.equal(okRes.status, 200);

    const badRes = await handleRequest(
      makeProxyRequest('https://example.com/bad', { token: 'wrong-token' }),
      ENV,
      async () => new Response('nope', { status: 200 }),
    );
    assert.equal(badRes.status, 401);
    assert.equal(invoked, 2);
  } finally {
    if (original === undefined) {
      delete crypto.subtle.timingSafeEqual;
    } else {
      Object.defineProperty(crypto.subtle, 'timingSafeEqual', {
        configurable: true,
        value: original,
      });
    }
  }
});

test('enforces SSRF and anti-loop rejections on initial targets without calling upstreamFetch', async () => {
  let called = 0;
  const upstreamFetch = async () => {
    called++;
    return new Response('should not run');
  };

  const blockedUrls = [
    'http://example.com/insecure',
    'ftp://example.com/file',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com/secret',
    'https://user@example.com/secret',
    'https://@example.com/secret',
    'https://127.0.0.1/admin',
    'https://0x7f000001/admin',
    'https://2130706433/admin',
    'https://0.0.0.0/',
    'https://10.0.0.1/internal',
    'https://172.16.5.4/internal',
    'https://192.168.1.1/router',
    'https://169.254.169.254/latest/meta-data/',
    'https://100.64.0.1/cgnat',
    'https://224.0.0.1/multicast',
    'https://255.255.255.255/broadcast',
    'https://[::1]/loopback',
    'https://[::]/unspecified',
    'https://[fc00::1]/ula',
    'https://[fd12:3456:789a::1]/ula',
    'https://[fe80::1]/link-local',
    'https://[ff02::1]/multicast',
    'https://[64:ff9b::1]/nat64',
    'https://[64:ff9b:1::1]/nat64-local',
    'https://[2002:7f00:1::1]/6to4',
    'https://[2001::1]/teredo',
    'https://[::ffff:127.0.0.1]/v4-mapped',
    'https://localhost/api',
    'https://localhost./api',
    'https://app.localhost/api',
    'https://printer.local/',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://metadata/',
    'https://ddonts.com/',
    'https://ddonts.com./',
    'https://kb.ddonts.com/api/v1/documents',
    'https://proxy.ddonts.com/health',
  ];

  for (const target of blockedUrls) {
    const res = await handleRequest(makeProxyRequest(target), ENV, upstreamFetch);
    assert.ok(res.status === 400 || res.status === 403, `Expected 400/403 for ${target}, got ${res.status}`);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.ok(body.error, `Expected JSON error payload for ${target}`);
  }

  // Missing or duplicate url query parameter must also reject cleanly.
  assert.equal((await handleRequest(makeProxyRequest(undefined), ENV, upstreamFetch)).status, 400);
  const dupUrl = new Request('https://proxy.ddonts.com/fetch?url=https://example.com&url=https://example.org', {
    headers: { Authorization: `Bearer ${VALID_TOKEN}` },
  });
  assert.equal((await handleRequest(dupUrl, ENV, upstreamFetch)).status, 400);
  assert.equal(called, 0);
});

test('allows legitimate public domain and public IPv4/IPv6 HTTPS targets', async () => {
  const seen = [];
  const upstreamFetch = async input => {
    const req = input instanceof Request ? input : new Request(input);
    seen.push(req.url);
    return new Response('ok', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  };

  for (const target of [
    'https://notddonts.com/article',
    'https://1.1.1.1/dns-query',
    'https://[2606:4700:4700::1111]/',
  ]) {
    const res = await handleRequest(makeProxyRequest(target), ENV, upstreamFetch);
    assert.equal(res.status, 200, `Expected 200 for ${target}`);
    assert.equal(await res.text(), 'ok');
  }
  assert.equal(seen.length, 3);
});

test('rejects redirects to blocked targets and cancels redirect stream before connecting', async () => {
  const blockedRedirectTargets = [
    'https://127.0.0.1/secret',
    'https://169.254.169.254/latest/meta-data/',
    'http://example.com/downgrade',
    'https://kb.ddonts.com/api/v1/auth/me',
    '//10.0.0.1/internal',
  ];

  for (const location of blockedRedirectTargets) {
    let calls = 0;
    let redirectCancelled = false;
    const upstreamFetch = async () => {
      calls++;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('redirecting'));
        },
        cancel() {
          redirectCancelled = true;
        },
      });
      return new Response(body, { status: 302, headers: { Location: location } });
    };

    const res = await handleRequest(makeProxyRequest('https://example.com/start'), ENV, upstreamFetch);
    assert.ok(res.status === 400 || res.status === 403, `Expected 400/403 for redirect ${location}, got ${res.status}`);
    assert.equal(calls, 1, `Redirect target ${location} must never be fetched`);
    assert.equal(redirectCancelled, true, `Redirect body for ${location} must be cancelled`);
  }
});

test('follows up to 3 validated HTTPS redirects and rejects on the 4th redirect hop', async () => {
  const visited = [];
  const upstreamFetch = async input => {
    const req = input instanceof Request ? input : new Request(input);
    visited.push(req.url);
    assert.equal(req.redirect, 'manual');
    const step = visited.length;
    if (step === 1) {
      return new Response(null, { status: 301, headers: { Location: '/hop-1' } });
    }
    if (step === 2) {
      return new Response(null, { status: 302, headers: { Location: 'https://cdn.example.org/hop-2' } });
    }
    if (step === 3) {
      return new Response(null, { status: 307, headers: { Location: '/hop-3' } });
    }
    return new Response('final-ok', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  };

  const okRes = await handleRequest(makeProxyRequest('https://example.com/start'), ENV, upstreamFetch);
  assert.equal(okRes.status, 200);
  assert.equal(await okRes.text(), 'final-ok');
  assert.deepEqual(visited, [
    'https://example.com/start',
    'https://example.com/hop-1',
    'https://cdn.example.org/hop-2',
    'https://cdn.example.org/hop-3',
  ]);

  let loopCancelled = false;
  let loopCalls = 0;
  const infiniteRedirectFetch = async input => {
    loopCalls++;
    const req = input instanceof Request ? input : new Request(input);
    const body = new ReadableStream({
      cancel() {
        loopCancelled = true;
      },
    });
    return new Response(body, { status: 302, headers: { Location: `${req.url}?n=${loopCalls}` } });
  };

  const tooManyRes = await handleRequest(makeProxyRequest('https://example.com/loop'), ENV, infiniteRedirectFetch);
  assert.equal(tooManyRes.status, 502);
  assert.equal(loopCalls, 4, 'Should perform initial fetch + 3 redirects max');
  assert.equal(loopCancelled, true);
  assert.equal((await tooManyRes.json()).error, 'too_many_redirects');

  const missingLocRes = await handleRequest(
    makeProxyRequest('https://example.com/missing-location'),
    ENV,
    async () => new Response(null, { status: 302 }),
  );
  assert.equal(missingLocRes.status, 502);
  assert.equal((await missingLocRes.json()).error, 'invalid_redirect');
});

test('strips sensitive request/response headers, sets fixed User-Agent, and handles HEAD cleanly', async () => {
  let capturedRequest = null;
  let upstreamCancelled = false;

  const upstreamFetch = async input => {
    capturedRequest = input instanceof Request ? input : new Request(input);
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('hello'));
        controller.close();
      },
      cancel() {
        upstreamCancelled = true;
      },
    });
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': '5',
        ETag: '"abc-123"',
        'Set-Cookie': 'leak=1; HttpOnly',
        'CF-Ray': 'upstream-ray',
        Server: 'internal-origin',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  };

  const req = makeProxyRequest('https://example.com/article', {
    headers: {
      Authorization: `Bearer ${VALID_TOKEN}`,
      Cookie: 'session=secret',
      'CF-Connecting-IP': '203.0.113.9',
      'CF-Ray': 'edge-ray',
      'X-Forwarded-For': '203.0.113.9',
      Accept: 'text/html, application/xhtml+xml',
      'User-Agent': 'SpoofedClient/9.9',
    },
  });

  const res = await handleRequest(req, ENV, upstreamFetch);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'hello');
  assert.ok(capturedRequest);
  assert.equal(capturedRequest.headers.get('authorization'), null);
  assert.equal(capturedRequest.headers.get('cookie'), null);
  assert.equal(capturedRequest.headers.get('cf-connecting-ip'), null);
  assert.equal(capturedRequest.headers.get('cf-ray'), null);
  assert.equal(capturedRequest.headers.get('x-forwarded-for'), null);
  assert.equal(capturedRequest.headers.get('accept'), 'text/html, application/xhtml+xml');
  assert.equal(capturedRequest.headers.get('user-agent'), 'DontsKb-Outbound-Proxy/1.0');

  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('content-length'), '5');
  assert.equal(res.headers.get('etag'), '"abc-123"');
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal(res.headers.get('cf-ray'), null);
  assert.equal(res.headers.get('server'), null);

  upstreamCancelled = false;
  const headRes = await handleRequest(
    makeProxyRequest('https://example.com/article', { method: 'HEAD' }),
    ENV,
    async () => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('should-be-cancelled'));
        },
        cancel() {
          upstreamCancelled = true;
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain', 'Content-Length': '19' } });
    },
  );
  assert.equal(headRes.status, 200);
  assert.equal(headRes.body, null);
  assert.equal(upstreamCancelled, true);
});

test('enforces 32 MiB limit on both advertised Content-Length and streamed overflow', async () => {
  let oversizedCancelled = false;
  const oversizedHeaderFetch = async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16));
      },
      cancel() {
        oversizedCancelled = true;
      },
    });
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(MAX_PROXY_BODY_BYTES + 1),
      },
    });
  };

  const res413 = await handleRequest(makeProxyRequest('https://example.com/huge.bin'), ENV, oversizedHeaderFetch);
  assert.equal(res413.status, 413);
  assert.equal(res413.headers.get('cache-control'), 'no-store');
  assert.equal((await res413.json()).error, 'payload_too_large');
  assert.equal(oversizedCancelled, true);

  let streamCancelled = false;
  const chunk = new Uint8Array(1024 * 1024); // 1 MiB
  let emittedChunks = 0;
  const overflowingStreamFetch = async () => {
    const body = new ReadableStream({
      pull(controller) {
        emittedChunks++;
        if (emittedChunks <= 64) {
          controller.enqueue(chunk);
        } else {
          controller.close();
        }
      },
      cancel() {
        streamCancelled = true;
      },
    });
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
  };

  const streamRes = await handleRequest(
    makeProxyRequest('https://example.com/chunked-huge'),
    ENV,
    overflowingStreamFetch,
  );
  assert.equal(streamRes.status, 200);
  await assert.rejects(() => streamRes.arrayBuffer(), /exceeded/i);
  assert.equal(streamCancelled, true);
  assert.ok(emittedChunks < 64, `Expected early abort, emitted ${emittedChunks} chunks`);

  // Exact 32 MiB boundary must pass without error.
  let exactChunks = 0;
  const exactStreamRes = await handleRequest(makeProxyRequest('https://example.com/exact-32mib'), ENV, async () => {
    const body = new ReadableStream({
      pull(controller) {
        if (exactChunks < 32) {
          exactChunks++;
          controller.enqueue(chunk);
        } else {
          controller.close();
        }
      },
    });
    return new Response(body, {
      status: 200,
      headers: { 'Content-Length': String(MAX_PROXY_BODY_BYTES), 'Content-Type': 'application/octet-stream' },
    });
  });
  assert.equal(exactStreamRes.status, 200);
  assert.equal((await exactStreamRes.arrayBuffer()).byteLength, MAX_PROXY_BODY_BYTES);

  // HEAD on oversized Content-Length returns 413 with empty body.
  const head413 = await handleRequest(
    makeProxyRequest('https://example.com/huge.bin', { method: 'HEAD' }),
    ENV,
    oversizedHeaderFetch,
  );
  assert.equal(head413.status, 413);
  assert.equal(head413.body, null);
});

test('omits Content-Length when upstream sends Content-Encoding and returns redacted 502 on fetch error', async () => {
  const gzipRes = await handleRequest(makeProxyRequest('https://example.com/encoded'), ENV, async () => {
    return new Response('decoded-payload', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain',
        'Content-Encoding': 'gzip',
        'Content-Length': '5',
      },
    });
  });
  assert.equal(gzipRes.status, 200);
  assert.equal(gzipRes.headers.get('content-length'), null);
  assert.equal(await gzipRes.text(), 'decoded-payload');

  const logged = [];
  const origConsoleError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const errRes = await handleRequest(makeProxyRequest('https://example.com/secret?apiKey=leaked'), ENV, async () => {
      throw new Error('connection reset');
    });
    assert.equal(errRes.status, 502);
    assert.equal((await errRes.json()).error, 'upstream_fetch_failed');
  } finally {
    console.error = origConsoleError;
  }
  assert.equal(logged.length, 1);
  const parsedLog = JSON.parse(logged[0]);
  assert.equal(parsedLog.event, 'outbound_proxy_fetch_failed');
  assert.equal(parsedLog.host, 'example.com');
  assert.doesNotMatch(logged[0], /apiKey|leaked|test-proxy-auth-token/);
});

test('streams upstream chunks incrementally without buffering full response', async () => {
  let pushSecondChunk;
  const secondChunkGate = new Promise(resolve => {
    pushSecondChunk = resolve;
  });

  const upstreamFetch = async () => {
    const body = new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode('chunk-1|'));
        await secondChunkGate;
        controller.enqueue(new TextEncoder().encode('chunk-2'));
        controller.close();
      },
    });
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  };

  const res = await handleRequest(makeProxyRequest('https://example.com/stream'), ENV, upstreamFetch);
  assert.equal(res.status, 200);
  assert.ok(res.body);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const first = await reader.read();
  assert.equal(first.done, false);
  assert.equal(decoder.decode(first.value), 'chunk-1|');

  pushSecondChunk();
  const second = await reader.read();
  assert.equal(second.done, false);
  assert.equal(decoder.decode(second.value), 'chunk-2');

  const done = await reader.read();
  assert.equal(done.done, true);
});

test('/proxy validates X-Proxy-Authorization separately from upstream Authorization and supports API methods', async () => {
  let upstreamCalls = 0;
  const unexpectedFetch = async () => {
    upstreamCalls++;
    return new Response('unexpected');
  };

  // Plain Authorization without X-Proxy-Authorization must be rejected with 401.
  const onlyUpstreamAuth = makeRelayRequest('https://api.e2b.app/sandboxes', {
    proxyToken: null,
    headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    body: '{}',
  });
  assert.equal((await handleRequest(onlyUpstreamAuth, ENV, unexpectedFetch)).status, 401);

  const wrongToken = makeRelayRequest('https://api.e2b.app/sandboxes', {
    proxyToken: `${VALID_TOKEN}-bad`,
    body: '{}',
  });
  assert.equal((await handleRequest(wrongToken, ENV, unexpectedFetch)).status, 401);

  // Unsupported method on /proxy returns 405 with Allow listing supported methods.
  const optionsRes = await handleRequest(
    makeRelayRequest('https://api.e2b.app/sandboxes', { method: 'OPTIONS' }),
    ENV,
    unexpectedFetch,
  );
  assert.equal(optionsRes.status, 405);
  assert.equal(optionsRes.headers.get('allow'), 'GET, HEAD, POST, PUT, PATCH, DELETE');
  assert.equal(upstreamCalls, 0);

  // Supports GET, HEAD, POST, PUT, PATCH, DELETE while forwarding upstream headers and stripping proxy/CF headers.
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    let forwarded = null;
    const bodyText = method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify({ method });
    const req = makeRelayRequest('https://api.tavily.com/search?mode=fast', {
      method,
      headers: {
        Authorization: 'Bearer tvly-upstream-key',
        'X-API-Key': 'e2b-api-key',
        'Connect-Protocol-Version': '1',
        'Mcp-Session-Id': 'sess-123',
        'Content-Type': 'application/json',
        Cookie: 'local-cookie=secret',
        'CF-Connecting-IP': '203.0.113.10',
        'CF-Ray': 'incoming-ray',
        'X-Forwarded-For': '203.0.113.10',
      },
      body: bodyText,
    });

    let capturedRequestBody = '';
    const res = await handleRequest(req, ENV, async input => {
      forwarded = input instanceof Request ? input : new Request(input);
      assert.equal(forwarded.redirect, 'manual');
      if (bodyText !== undefined) {
        capturedRequestBody = await forwarded.text();
      }
      return new Response(method === 'HEAD' ? null : `ok:${method}`, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Mcp-Session-Id': 'resp-sess-456',
          'Set-Cookie': 'upstream=drop-me',
          'CF-Ray': 'upstream-ray',
          Server: 'upstream-server',
        },
      });
    });

    assert.equal(res.status, 200);
    assert.ok(forwarded);
    assert.equal(forwarded.url, 'https://api.tavily.com/search?mode=fast');
    assert.equal(forwarded.method, method);
    assert.equal(forwarded.headers.get('x-proxy-authorization'), null);
    assert.equal(forwarded.headers.get('cookie'), null);
    assert.equal(forwarded.headers.get('cf-connecting-ip'), null);
    assert.equal(forwarded.headers.get('cf-ray'), null);
    assert.equal(forwarded.headers.get('x-forwarded-for'), null);
    assert.equal(forwarded.headers.get('authorization'), 'Bearer tvly-upstream-key');
    assert.equal(forwarded.headers.get('x-api-key'), 'e2b-api-key');
    assert.equal(forwarded.headers.get('connect-protocol-version'), '1');
    assert.equal(forwarded.headers.get('mcp-session-id'), 'sess-123');
    if (bodyText !== undefined) {
      assert.equal(capturedRequestBody, bodyText);
    }
    assert.equal(res.headers.get('mcp-session-id'), 'resp-sess-456');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(res.headers.get('cf-ray'), null);
    assert.equal(res.headers.get('server'), null);
    if (method !== 'HEAD') {
      assert.equal(await res.text(), `ok:${method}`);
    }
  }
});

test('/proxy enforces SSRF, does NOT auto-follow redirects, caps request/response bodies, and redacts logs', async () => {
  let upstreamCalls = 0;
  for (const blocked of ['http://api.e2b.app/sandboxes', 'https://127.0.0.1/admin', 'https://kb.ddonts.com/api']) {
    const res = await handleRequest(
      makeRelayRequest(blocked, { method: 'POST', body: '{}' }),
      ENV,
      async () => {
        upstreamCalls++;
        return new Response('nope');
      },
    );
    assert.ok(res.status === 400 || res.status === 403);
  }
  assert.equal(upstreamCalls, 0);

  // Does not auto-follow upstream 302 so credentials are never leaked to redirect Location.
  const redirectRes = await handleRequest(
    makeRelayRequest('https://api.e2b.app/redirect', { method: 'GET' }),
    ENV,
    async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'https://evil.example.com/steal', 'Set-Cookie': 'dropped=1' },
      }),
  );
  assert.equal(redirectRes.status, 302);
  assert.equal(redirectRes.headers.get('location'), 'https://evil.example.com/steal');
  assert.equal(redirectRes.headers.get('set-cookie'), null);

  // Request body exceeding 32 MiB is rejected with 413 (both advertised Content-Length and streamed).
  const reqHeader413 = await handleRequest(
    makeRelayRequest('https://api.e2b.app/files', {
      method: 'POST',
      headers: { 'Content-Length': String(MAX_PROXY_BODY_BYTES + 1) },
      body: 'small',
    }),
    ENV,
    async () => new Response('should-not-run'),
  );
  assert.equal(reqHeader413.status, 413);
  assert.equal((await reqHeader413.json()).error, 'payload_too_large');

  const bigChunk = new Uint8Array(1024 * 1024);
  let sentChunks = 0;
  const overflowingBody = new ReadableStream({
    pull(controller) {
      sentChunks++;
      if (sentChunks <= 33) {
        controller.enqueue(bigChunk);
      } else {
        controller.close();
      }
    },
  });
  const reqStream413 = await handleRequest(
    makeRelayRequest('https://api.e2b.app/files', { method: 'POST', body: overflowingBody }),
    ENV,
    async input => {
      const req = input instanceof Request ? input : new Request(input);
      await req.arrayBuffer();
      return new Response('unexpected');
    },
  );
  assert.equal(reqStream413.status, 413);
  assert.equal((await reqStream413.json()).error, 'payload_too_large');

  // Redacted error log on upstream transport error (no tokens or query params leaked).
  const logged = [];
  const origError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const errRes = await handleRequest(
      makeRelayRequest('https://api.e2b.app/sandboxes?token=secret-query', { method: 'POST', body: '{}' }),
      ENV,
      async () => {
        throw new Error('tls timeout');
      },
    );
    assert.equal(errRes.status, 502);
    assert.equal((await errRes.json()).error, 'upstream_fetch_failed');
  } finally {
    console.error = origError;
  }
  assert.equal(logged.length, 1);
  const parsedLog = JSON.parse(logged[0]);
  assert.equal(parsedLog.event, 'outbound_proxy_relay_failed');
  assert.equal(parsedLog.method, 'POST');
  assert.equal(parsedLog.host, 'api.e2b.app');
  assert.doesNotMatch(logged[0], /secret-query|test-proxy-auth-token/);
});

test('/proxy routes only official api.openai.com to OPENAI_UPSTREAM_ORIGIN and never other OpenAI-style hosts', async () => {
  const upstreamOrigin = 'https://egress.example.run.app';
  const envWithUpstream = { PROXY_AUTH_TOKEN: VALID_TOKEN, OPENAI_UPSTREAM_ORIGIN: upstreamOrigin };

  let forwarded = null;
  const openAiRes = await handleRequest(
    makeRelayRequest('https://api.openai.com/v1/embeddings?trace=1', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer sk-openai-secret',
        'Content-Type': 'application/json',
        'CF-IPCountry': 'CN',
        'X-Forwarded-For': '203.0.113.10',
      },
      body: '{"model":"text-embedding-3-small","input":["hi"]}',
    }),
    envWithUpstream,
    async input => {
      forwarded = input instanceof Request ? input : new Request(input);
      return new Response('{"data":[]}', {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-Id': 'req-openai-1',
          'OpenAI-Processing-Ms': '12',
          'OpenAI-Version': '2020-10-01',
          'Set-Cookie': 'cf_bm=drop-me',
        },
      });
    },
  );
  assert.equal(openAiRes.status, 200);
  assert.ok(forwarded);
  assert.equal(forwarded.url, `${upstreamOrigin}/v1/embeddings?trace=1`);
  assert.equal(forwarded.headers.get('x-proxy-authorization'), `Bearer ${VALID_TOKEN}`);
  assert.equal(forwarded.headers.get('authorization'), 'Bearer sk-openai-secret');
  assert.equal(forwarded.headers.get('cf-ipcountry'), null);
  assert.equal(forwarded.headers.get('x-forwarded-for'), null);
  assert.equal(openAiRes.headers.get('x-request-id'), 'req-openai-1');
  assert.equal(openAiRes.headers.get('openai-processing-ms'), '12');
  assert.equal(openAiRes.headers.get('openai-version'), '2020-10-01');
  assert.equal(openAiRes.headers.get('set-cookie'), null);

  // OpenAI-compatible / third-party hosts and non-443 ports must NEVER route to OPENAI_UPSTREAM_ORIGIN
  // and must NEVER receive X-Proxy-Authorization.
  for (const target of [
    'https://openrouter.ai/api/v1/responses',
    'https://api.deepseek.com/v1/chat/completions',
    'https://api.openai.com.evil.example/v1/models',
    'https://api.openai.com:8443/v1/models',
  ]) {
    let seen = null;
    const res = await handleRequest(
      makeRelayRequest(target, {
        method: 'POST',
        headers: { Authorization: 'Bearer sk-third-party' },
        body: '{}',
      }),
      envWithUpstream,
      async input => {
        seen = input instanceof Request ? input : new Request(input);
        return new Response('ok', { status: 200 });
      },
    );
    assert.equal(res.status, 200);
    assert.equal(seen.url, target);
    assert.equal(seen.headers.get('x-proxy-authorization'), null);
    assert.equal(seen.headers.get('authorization'), 'Bearer sk-third-party');
  }
});

test('/openai/* relays official OpenAI paths to OPENAI_UPSTREAM_ORIGIN with SSE streaming, auth, validation, and redacted logs', async () => {
  const upstreamOrigin = 'https://egress.example.run.app';
  const envWithUpstream = { PROXY_AUTH_TOKEN: VALID_TOKEN, OPENAI_UPSTREAM_ORIGIN: `${upstreamOrigin}/` };

  // Missing or wrong X-Proxy-Authorization returns 401 without calling upstream.
  let calls = 0;
  const unexpectedFetch = async () => {
    calls++;
    return new Response('unexpected');
  };
  const noAuth = await handleRequest(
    new Request('https://proxy.ddonts.com/openai/v1/models', { method: 'GET' }),
    envWithUpstream,
    unexpectedFetch,
  );
  assert.equal(noAuth.status, 401);

  const optionsRes = await handleRequest(
    new Request('https://proxy.ddonts.com/openai/v1/responses', {
      method: 'OPTIONS',
      headers: { 'X-Proxy-Authorization': `Bearer ${VALID_TOKEN}` },
    }),
    envWithUpstream,
    unexpectedFetch,
  );
  assert.equal(optionsRes.status, 405);

  // Protocol-relative path smuggling must be rejected with 400.
  const smuggle = await handleRequest(
    new Request('https://proxy.ddonts.com/openai//evil.example/v1/models', {
      method: 'GET',
      headers: { 'X-Proxy-Authorization': `Bearer ${VALID_TOKEN}` },
    }),
    envWithUpstream,
    unexpectedFetch,
  );
  assert.equal(smuggle.status, 400);

  // Misconfigured OPENAI_UPSTREAM_ORIGIN fails closed with 503.
  for (const badOrigin of [
    'http://egress.example.run.app',
    'https://127.0.0.1',
    'https://proxy.ddonts.com',
    'https://egress.example.run.app/with-path',
    'https://egress.example.run.app?a=1',
  ]) {
    const badRes = await handleRequest(
      new Request('https://proxy.ddonts.com/openai/v1/models', {
        method: 'GET',
        headers: { 'X-Proxy-Authorization': `Bearer ${VALID_TOKEN}` },
      }),
      { PROXY_AUTH_TOKEN: VALID_TOKEN, OPENAI_UPSTREAM_ORIGIN: badOrigin },
      unexpectedFetch,
    );
    assert.equal(badRes.status, 503, `Expected 503 for bad OPENAI_UPSTREAM_ORIGIN ${badOrigin}`);
    assert.equal((await badRes.json()).error, 'proxy_not_configured');
  }
  assert.equal(calls, 0);

  // Streaming SSE through /openai/v1/responses preserves chunks without buffering and forwards auth to Cloud Run.
  let capturedReq = null;
  let releaseSecond;
  const gate = new Promise(resolve => {
    releaseSecond = resolve;
  });
  const sseRes = await handleRequest(
    new Request('https://proxy.ddonts.com/openai/v1/responses?stream=true', {
      method: 'POST',
      headers: {
        'X-Proxy-Authorization': `Bearer ${VALID_TOKEN}`,
        Authorization: 'Bearer sk-openai-live',
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.5',
      },
      body: '{"model":"gpt-5.4","stream":true}',
    }),
    envWithUpstream,
    async input => {
      capturedReq = input instanceof Request ? input : new Request(input);
      const body = new ReadableStream({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"delta":"a"}\n\n'));
          await gate;
          controller.enqueue(new TextEncoder().encode('data: {"delta":"b"}\n\n'));
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream',
          'X-Accel-Buffering': 'no',
          'X-Request-Id': 'req-sse-1',
        },
      });
    },
  );
  assert.equal(sseRes.status, 200);
  assert.equal(capturedReq.url, `${upstreamOrigin}/v1/responses?stream=true`);
  assert.equal(capturedReq.headers.get('x-proxy-authorization'), `Bearer ${VALID_TOKEN}`);
  assert.equal(capturedReq.headers.get('authorization'), 'Bearer sk-openai-live');
  assert.equal(capturedReq.headers.get('cf-connecting-ip'), null);
  assert.equal(sseRes.headers.get('x-accel-buffering'), 'no');
  assert.equal(sseRes.headers.get('x-request-id'), 'req-sse-1');

  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  assert.equal(decoder.decode((await reader.read()).value), 'data: {"delta":"a"}\n\n');
  releaseSecond();
  assert.equal(decoder.decode((await reader.read()).value), 'data: {"delta":"b"}\n\n');
  assert.equal((await reader.read()).done, true);

  // Without OPENAI_UPSTREAM_ORIGIN, /openai/* falls back directly to https://api.openai.com without X-Proxy-Authorization.
  let directReq = null;
  const directRes = await handleRequest(
    new Request('https://proxy.ddonts.com/openai/v1/models', {
      method: 'GET',
      headers: {
        'X-Proxy-Authorization': `Bearer ${VALID_TOKEN}`,
        Authorization: 'Bearer sk-direct',
      },
    }),
    ENV,
    async input => {
      directReq = input instanceof Request ? input : new Request(input);
      return new Response('{"data":[]}', { status: 200 });
    },
  );
  assert.equal(directRes.status, 200);
  assert.equal(directReq.url, 'https://api.openai.com/v1/models');
  assert.equal(directReq.headers.get('x-proxy-authorization'), null);
  assert.equal(directReq.headers.get('authorization'), 'Bearer sk-direct');

  // Error logs must NEVER leak OPENAI_UPSTREAM_ORIGIN hostname.
  const logged = [];
  const origError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const errRes = await handleRequest(
      new Request('https://proxy.ddonts.com/openai/v1/responses', {
        method: 'POST',
        headers: { 'X-Proxy-Authorization': `Bearer ${VALID_TOKEN}` },
        body: '{}',
      }),
      envWithUpstream,
      async () => {
        throw new Error('upstream reset');
      },
    );
    assert.equal(errRes.status, 502);
  } finally {
    console.error = origError;
  }
  assert.equal(logged.length, 1);
  const logEntry = JSON.parse(logged[0]);
  assert.equal(logEntry.host, 'api.openai.com');
  assert.doesNotMatch(logged[0], /egress\.example\.run\.app|test-proxy-auth-token/);
});
