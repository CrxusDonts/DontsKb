export interface ProxyEnv {
  PROXY_AUTH_TOKEN?: string;
  OPENAI_UPSTREAM_ORIGIN?: string;
}

const OPENAI_API_HOST = 'api.openai.com';
const OPENAI_PATH_PREFIX = '/openai';

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export const MAX_PROXY_BODY_BYTES = 33_554_432; // 32 MiB
export const MAX_PROXY_REDIRECTS = 3;
const MAX_TARGET_URL_LENGTH = 4096;
const PROXY_USER_AGENT = 'DontsKb-Outbound-Proxy/1.0';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const EMPTY_BODY_STATUSES = new Set([204, 205, 304]);
const RELAY_ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const BLOCKED_EXACT_HOSTS = new Set(['localhost', 'ddonts.com']);
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.invalid', '.ddonts.com'];
const STRIPPED_RELAY_REQUEST_HEADERS = new Set([
  'x-proxy-authorization',
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'cookie',
  'content-length',
  'accept-encoding',
  'cdn-loop',
  'true-client-ip',
  'x-real-ip',
]);
const STRIPPED_RELAY_REQUEST_PREFIXES = ['cf-', 'x-forwarded-', 'x-amzn-'];
const SAFE_RELAY_RESPONSE_HEADERS = [
  'content-type',
  'etag',
  'mcp-session-id',
  'connect-content-encoding',
  'connect-accept-encoding',
  'retry-after',
  'x-request-id',
  'openai-processing-ms',
  'openai-version',
  'x-accel-buffering',
];

// Matches ASCII control characters and whitespace anywhere in target URLs or headers.
const UNSAFE_TEXT_CHARS = /[\u0000-\u001f\u007f\s]/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const BEARER_HEADER_PATTERN = /^Bearer\s+(\S+)$/i;

type TimingSafeSubtleCrypto = SubtleCrypto & {
  timingSafeEqual?: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
};

type TargetValidationResult =
  | { ok: true; url: URL }
  | { ok: false; status: 400 | 403; error: 'invalid_url' | 'blocked_target'; message: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function jsonResponse(
  status: number,
  payload: Record<string, unknown>,
  method: string,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(method === 'HEAD' ? null : JSON.stringify(payload), {
    status,
    headers,
  });
}

async function constantTimeTokenMatch(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  const subtle = crypto.subtle as TimingSafeSubtleCrypto;
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(providedDigest, expectedDigest);
  }
  const left = new Uint8Array(providedDigest);
  const right = new Uint8Array(expectedDigest);
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(part)) {
      return null;
    }
    const value = Number(part);
    if (value < 0 || value > 255) {
      return null;
    }
    octets.push(value);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function isBlockedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) {
    return true;
  }
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) {
    return true;
  }
  if (a === 203 && b === 0 && c === 113) {
    return true;
  }
  return false;
}

function parseIpv6Hextets(literal: string): Uint16Array | null {
  if (!literal || literal.includes('%')) {
    return null;
  }
  const doubleColonParts = literal.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const expandGroup = (section: string): number[] | null => {
    if (!section) {
      return [];
    }
    const tokens = section.split(':');
    const values: number[] = [];
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index] ?? '';
      if (token.includes('.')) {
        if (index !== tokens.length - 1) {
          return null;
        }
        const octets = parseIpv4Octets(token);
        if (!octets) {
          return null;
        }
        values.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/i.test(token)) {
        return null;
      }
      values.push(Number.parseInt(token, 16));
    }
    return values;
  };

  if (doubleColonParts.length === 1) {
    const groups = expandGroup(doubleColonParts[0] ?? '');
    if (!groups || groups.length !== 8) {
      return null;
    }
    return Uint16Array.from(groups);
  }

  const left = expandGroup(doubleColonParts[0] ?? '');
  const right = expandGroup(doubleColonParts[1] ?? '');
  if (!left || !right || left.length + right.length >= 8) {
    return null;
  }
  const zeros = new Array<number>(8 - left.length - right.length).fill(0);
  return Uint16Array.from([...left, ...zeros, ...right]);
}

function isBlockedIpv6(words: Uint16Array): boolean {
  const w0 = words[0] ?? 0;
  const w1 = words[1] ?? 0;
  const w2 = words[2] ?? 0;
  // Require global unicast 2000::/3, rejecting ::, ::1, ::ffff:0:0/96, 64:ff9b::/96, ULA fc00::/7, fe80::/10, ff00::/8.
  if ((w0 & 0xe000) !== 0x2000) {
    return true;
  }
  // Reject 6to4 (2002::/16) and legacy 6bone (3ffe::/16) IPv6-transition prefixes.
  if (w0 === 0x2002 || w0 === 0x3ffe) {
    return true;
  }
  // Reject Teredo (2001::/32), 2001:1::/32, benchmarking (2001:2::/48), ORCHID(v2) (2001:10::/28, 2001:20::/28), and docs (2001:db8::/32).
  if (
    w0 === 0x2001 &&
    (w1 === 0x0000 ||
      w1 === 0x0001 ||
      (w1 === 0x0002 && w2 === 0x0000) ||
      (w1 & 0xfff0) === 0x0010 ||
      (w1 & 0xfff0) === 0x0020 ||
      w1 === 0x0db8)
  ) {
    return true;
  }
  return false;
}

function hasAuthorityAtSign(rawUrl: string): boolean {
  const schemeSeparator = rawUrl.indexOf('://');
  const start = schemeSeparator >= 0 ? schemeSeparator + 3 : rawUrl.startsWith('//') ? 2 : -1;
  if (start < 0) {
    return false;
  }
  const rest = rawUrl.slice(start);
  const authorityEnd = rest.search(/[/?#]/);
  const authority = authorityEnd >= 0 ? rest.slice(0, authorityEnd) : rest;
  return authority.includes('@');
}

function validateTargetUrl(rawTarget: string, baseUrl: URL | null, requestHostname: string): TargetValidationResult {
  const candidate = baseUrl ? rawTarget.trim() : rawTarget;
  if (!candidate || candidate.length > MAX_TARGET_URL_LENGTH || UNSAFE_TEXT_CHARS.test(candidate)) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_url',
      message: 'Target URL is missing, too long, or contains invalid characters.',
    };
  }
  if (hasAuthorityAtSign(candidate)) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_url',
      message: 'Target URL must not contain user credentials.',
    };
  }

  let parsed: URL;
  try {
    parsed = baseUrl ? new URL(candidate, baseUrl) : new URL(candidate);
  } catch {
    return {
      ok: false,
      status: 400,
      error: 'invalid_url',
      message: 'Target URL is malformed.',
    };
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return {
      ok: false,
      status: 400,
      error: 'invalid_url',
      message: 'Target URL must not contain user credentials.',
    };
  }
  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      status: 400,
      error: 'invalid_url',
      message: 'Only https:// target URLs are permitted.',
    };
  }

  const rawHost = parsed.hostname.toLowerCase();
  if (!rawHost || rawHost.includes('%')) {
    return {
      ok: false,
      status: 403,
      error: 'blocked_target',
      message: 'Target host is not allowed.',
    };
  }

  const host = rawHost.endsWith('.') ? rawHost.slice(0, -1) : rawHost;
  if (!host || host.endsWith('.') || host.includes('..')) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_url',
      message: 'Target host is invalid.',
    };
  }

  if (host.startsWith('[') && host.endsWith(']')) {
    const words = parseIpv6Hextets(host.slice(1, -1));
    if (!words || isBlockedIpv6(words)) {
      return {
        ok: false,
        status: 403,
        error: 'blocked_target',
        message: 'Target IPv6 literal is blocked.',
      };
    }
    return { ok: true, url: parsed };
  }

  if (/^[0-9.]+$/.test(host)) {
    const octets = parseIpv4Octets(host);
    if (!octets || isBlockedIpv4(octets)) {
      return {
        ok: false,
        status: 403,
        error: 'blocked_target',
        message: 'Target IPv4 literal is blocked.',
      };
    }
    return { ok: true, url: parsed };
  }

  const normalizedRequestHost = requestHostname.toLowerCase().replace(/\.$/, '');
  if (
    BLOCKED_EXACT_HOSTS.has(host) ||
    BLOCKED_HOST_SUFFIXES.some(suffix => host.endsWith(suffix)) ||
    (normalizedRequestHost !== '' && host === normalizedRequestHost) ||
    !host.includes('.')
  ) {
    return {
      ok: false,
      status: 403,
      error: 'blocked_target',
      message: 'Target host is blocked by SSRF and anti-loop policy.',
    };
  }

  return { ok: true, url: parsed };
}

function sanitizeAcceptHeader(rawAccept: string | null): string {
  if (!rawAccept) {
    return '*/*';
  }
  const trimmed = rawAccept.trim();
  if (!trimmed || trimmed.length > 512 || CONTROL_CHARS.test(trimmed)) {
    return '*/*';
  }
  return trimmed;
}

function parseContentLength(raw: string | null): number | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

async function authorizeProxyRequest(
  request: Request,
  env: ProxyEnv,
  headerName: 'authorization' | 'x-proxy-authorization',
): Promise<Response | null> {
  const expectedToken = env.PROXY_AUTH_TOKEN;
  if (typeof expectedToken !== 'string' || expectedToken.trim().length === 0) {
    return jsonResponse(
      503,
      { error: 'proxy_not_configured', message: 'Proxy authentication secret is not configured.' },
      request.method,
    );
  }

  const authHeader = request.headers.get(headerName);
  const bearerMatch = authHeader ? BEARER_HEADER_PATTERN.exec(authHeader.trim()) : null;
  const providedToken = bearerMatch?.[1];
  if (!providedToken || !(await constantTimeTokenMatch(providedToken, expectedToken))) {
    const extraHeaders = headerName === 'authorization' ? { 'WWW-Authenticate': 'Bearer' } : undefined;
    return jsonResponse(
      401,
      { error: 'unauthorized', message: 'Valid Bearer authentication is required.' },
      request.method,
      extraHeaders,
    );
  }
  return null;
}

function validateSingleTargetParam(
  request: Request,
  requestUrl: URL,
): { ok: true; url: URL } | { ok: false; response: Response } {
  const targetParams = requestUrl.searchParams.getAll('url');
  if (targetParams.length !== 1) {
    return {
      ok: false,
      response: jsonResponse(
        400,
        { error: 'invalid_url', message: 'Exactly one url query parameter is required.' },
        request.method,
      ),
    };
  }
  const validation = validateTargetUrl(targetParams[0] ?? '', null, requestUrl.hostname);
  if (!validation.ok) {
    return {
      ok: false,
      response: jsonResponse(
        validation.status,
        { error: validation.error, message: validation.message },
        request.method,
      ),
    };
  }
  return { ok: true, url: validation.url };
}

function createByteLimitTransform(limitMessage: string, onOverflow?: () => void): TransformStream<Uint8Array, Uint8Array> {
  let bytesTransferred = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytesTransferred += chunk.byteLength;
      if (bytesTransferred > MAX_PROXY_BODY_BYTES) {
        onOverflow?.();
        controller.error(new RangeError(limitMessage));
        return;
      }
      controller.enqueue(chunk);
    },
  });
}

function buildSafeResponseHeaders(upstreamResponse: Response, parsedContentLength: number | null): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const contentType = upstreamResponse.headers.get('content-type');
  if (contentType && !CONTROL_CHARS.test(contentType)) {
    headers.set('Content-Type', contentType);
  }
  const etag = upstreamResponse.headers.get('etag');
  if (etag && !CONTROL_CHARS.test(etag)) {
    headers.set('ETag', etag);
  }
  const contentEncoding = upstreamResponse.headers.get('content-encoding')?.trim().toLowerCase();
  if (parsedContentLength !== null && (!contentEncoding || contentEncoding === 'identity')) {
    headers.set('Content-Length', String(parsedContentLength));
  }
  return headers;
}

function buildRelayRequestHeaders(incomingHeaders: Headers): Headers {
  const headers = new Headers();
  incomingHeaders.forEach((value, rawName) => {
    const name = rawName.toLowerCase();
    if (STRIPPED_RELAY_REQUEST_HEADERS.has(name)) {
      return;
    }
    if (STRIPPED_RELAY_REQUEST_PREFIXES.some(prefix => name.startsWith(prefix))) {
      return;
    }
    if (CONTROL_CHARS.test(value)) {
      return;
    }
    headers.append(rawName, value);
  });
  if (!headers.has('user-agent')) {
    headers.set('User-Agent', PROXY_USER_AGENT);
  }
  return headers;
}

function buildRelayResponseHeaders(upstreamResponse: Response, parsedContentLength: number | null): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  for (const name of SAFE_RELAY_RESPONSE_HEADERS) {
    const value = upstreamResponse.headers.get(name);
    if (value && !CONTROL_CHARS.test(value)) {
      headers.set(name, value);
    }
  }
  if (REDIRECT_STATUSES.has(upstreamResponse.status)) {
    const location = upstreamResponse.headers.get('location');
    if (location && !CONTROL_CHARS.test(location)) {
      headers.set('Location', location);
    }
  }
  const contentEncoding = upstreamResponse.headers.get('content-encoding')?.trim().toLowerCase();
  if (parsedContentLength !== null && (!contentEncoding || contentEncoding === 'identity')) {
    headers.set('Content-Length', String(parsedContentLength));
  }
  return headers;
}

async function handleFetchProxy(
  request: Request,
  requestUrl: URL,
  env: ProxyEnv,
  upstreamFetch: FetchLike,
): Promise<Response> {
  const authError = await authorizeProxyRequest(request, env, 'authorization');
  if (authError) {
    return authError;
  }

  const targetResult = validateSingleTargetParam(request, requestUrl);
  if (!targetResult.ok) {
    return targetResult.response;
  }

  const upstreamHeaders = new Headers({
    Accept: sanitizeAcceptHeader(request.headers.get('accept')),
    'User-Agent': PROXY_USER_AGENT,
  });

  let currentUrl = targetResult.url;
  for (let redirects = 0; redirects <= MAX_PROXY_REDIRECTS; redirects++) {
    let upstreamResponse: Response;
    try {
      upstreamResponse = await upstreamFetch(
        new Request(currentUrl.toString(), {
          method: request.method,
          headers: upstreamHeaders,
          redirect: 'manual',
        }),
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'outbound_proxy_fetch_failed',
          hop: redirects,
          host: currentUrl.hostname,
          error: errorMessage(error),
        }),
      );
      return jsonResponse(
        502,
        { error: 'upstream_fetch_failed', message: 'Failed to reach upstream HTTPS target.' },
        request.method,
      );
    }

    if (REDIRECT_STATUSES.has(upstreamResponse.status)) {
      const location = upstreamResponse.headers.get('location');
      await upstreamResponse.body?.cancel();
      if (redirects >= MAX_PROXY_REDIRECTS) {
        return jsonResponse(
          502,
          { error: 'too_many_redirects', message: `Upstream exceeded maximum of ${MAX_PROXY_REDIRECTS} redirects.` },
          request.method,
        );
      }
      if (!location || location.trim().length === 0) {
        return jsonResponse(
          502,
          { error: 'invalid_redirect', message: 'Upstream redirect response omitted Location header.' },
          request.method,
        );
      }
      const nextValidation = validateTargetUrl(location, currentUrl, requestUrl.hostname);
      if (!nextValidation.ok) {
        return jsonResponse(
          nextValidation.status,
          { error: nextValidation.error, message: nextValidation.message },
          request.method,
        );
      }
      currentUrl = nextValidation.url;
      continue;
    }

    const parsedContentLength = parseContentLength(upstreamResponse.headers.get('content-length'));
    if (parsedContentLength !== null && parsedContentLength > MAX_PROXY_BODY_BYTES) {
      await upstreamResponse.body?.cancel();
      return jsonResponse(
        413,
        {
          error: 'payload_too_large',
          message: `Upstream response exceeded ${MAX_PROXY_BODY_BYTES} bytes limit.`,
        },
        request.method,
      );
    }

    const responseHeaders = buildSafeResponseHeaders(upstreamResponse, parsedContentLength);
    if (request.method === 'HEAD' || EMPTY_BODY_STATUSES.has(upstreamResponse.status) || !upstreamResponse.body) {
      await upstreamResponse.body?.cancel();
      return new Response(null, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    }

    const byteCounter = createByteLimitTransform(`Upstream response exceeded ${MAX_PROXY_BODY_BYTES} bytes limit`);
    return new Response(upstreamResponse.body.pipeThrough(byteCounter), {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  }

  return jsonResponse(
    502,
    { error: 'too_many_redirects', message: `Upstream exceeded maximum of ${MAX_PROXY_REDIRECTS} redirects.` },
    request.method,
  );
}

function isOfficialOpenAiTarget(targetUrl: URL): boolean {
  const host = targetUrl.hostname.toLowerCase().replace(/\.$/, '');
  return targetUrl.protocol === 'https:' && host === OPENAI_API_HOST && (targetUrl.port === '' || targetUrl.port === '443');
}

function resolveOpenAiUpstreamOrigin(
  env: ProxyEnv,
  requestHostname: string,
  method: string,
): { ok: true; origin: URL | null } | { ok: false; response: Response } {
  const rawOrigin = env.OPENAI_UPSTREAM_ORIGIN;
  if (typeof rawOrigin !== 'string' || rawOrigin.trim().length === 0) {
    return { ok: true, origin: null };
  }
  const validation = validateTargetUrl(rawOrigin.trim(), null, requestHostname);
  if (
    !validation.ok ||
    validation.url.pathname !== '/' ||
    validation.url.search !== '' ||
    validation.url.hash !== ''
  ) {
    return {
      ok: false,
      response: jsonResponse(
        503,
        { error: 'proxy_not_configured', message: 'OpenAI upstream origin configuration is invalid.' },
        method,
      ),
    };
  }
  return { ok: true, origin: validation.url };
}

function validateOpenAiPathTarget(
  request: Request,
  requestUrl: URL,
): { ok: true; url: URL } | { ok: false; response: Response } {
  const suffix = requestUrl.pathname.slice(OPENAI_PATH_PREFIX.length);
  const upstreamPath = suffix.length > 0 ? suffix : '/';
  if (
    !upstreamPath.startsWith('/') ||
    upstreamPath.startsWith('//') ||
    UNSAFE_TEXT_CHARS.test(upstreamPath) ||
    UNSAFE_TEXT_CHARS.test(requestUrl.search)
  ) {
    return {
      ok: false,
      response: jsonResponse(
        400,
        { error: 'invalid_url', message: 'OpenAI proxy path is invalid.' },
        request.method,
      ),
    };
  }
  let targetUrl: URL;
  try {
    targetUrl = new URL(`${upstreamPath}${requestUrl.search}`, `https://${OPENAI_API_HOST}`);
  } catch {
    return {
      ok: false,
      response: jsonResponse(
        400,
        { error: 'invalid_url', message: 'OpenAI proxy path is malformed.' },
        request.method,
      ),
    };
  }
  if (!isOfficialOpenAiTarget(targetUrl)) {
    return {
      ok: false,
      response: jsonResponse(
        400,
        { error: 'invalid_url', message: 'OpenAI proxy path must stay on api.openai.com.' },
        request.method,
      ),
    };
  }
  return { ok: true, url: targetUrl };
}

async function relayToValidatedTarget(
  request: Request,
  requestUrl: URL,
  targetUrl: URL,
  env: ProxyEnv,
  upstreamFetch: FetchLike,
): Promise<Response> {
  const requestContentLength = parseContentLength(request.headers.get('content-length'));
  if (requestContentLength !== null && requestContentLength > MAX_PROXY_BODY_BYTES) {
    await request.body?.cancel();
    return jsonResponse(
      413,
      {
        error: 'payload_too_large',
        message: `Relay request exceeded ${MAX_PROXY_BODY_BYTES} bytes limit.`,
      },
      request.method,
    );
  }

  let fetchUrl = targetUrl;
  let attachUpstreamProxyAuth = false;
  if (isOfficialOpenAiTarget(targetUrl)) {
    const upstreamOrigin = resolveOpenAiUpstreamOrigin(env, requestUrl.hostname, request.method);
    if (!upstreamOrigin.ok) {
      await request.body?.cancel();
      return upstreamOrigin.response;
    }
    if (upstreamOrigin.origin !== null) {
      fetchUrl = new URL(`${targetUrl.pathname}${targetUrl.search}`, upstreamOrigin.origin);
      attachUpstreamProxyAuth = true;
    }
  }

  const upstreamHeaders = buildRelayRequestHeaders(request.headers);
  if (attachUpstreamProxyAuth) {
    upstreamHeaders.set('X-Proxy-Authorization', `Bearer ${env.PROXY_AUTH_TOKEN!.trim()}`);
  }
  const requestInit: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers: upstreamHeaders,
    redirect: 'manual',
  };

  let requestOverflow = false;
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body !== null) {
    const requestLimiter = createByteLimitTransform(
      `Relay request exceeded ${MAX_PROXY_BODY_BYTES} bytes limit`,
      () => {
        requestOverflow = true;
      },
    );
    requestInit.body = request.body.pipeThrough(requestLimiter);
    requestInit.duplex = 'half';
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await upstreamFetch(new Request(fetchUrl.toString(), requestInit));
  } catch (error) {
    if (requestOverflow) {
      return jsonResponse(
        413,
        {
          error: 'payload_too_large',
          message: `Relay request exceeded ${MAX_PROXY_BODY_BYTES} bytes limit.`,
        },
        request.method,
      );
    }
    console.error(
      JSON.stringify({
        event: 'outbound_proxy_relay_failed',
        method: request.method,
        host: targetUrl.hostname,
        error: errorMessage(error),
      }),
    );
    return jsonResponse(
      502,
      { error: 'upstream_fetch_failed', message: 'Failed to reach upstream HTTPS target.' },
      request.method,
    );
  }

  const parsedContentLength = parseContentLength(upstreamResponse.headers.get('content-length'));
  if (parsedContentLength !== null && parsedContentLength > MAX_PROXY_BODY_BYTES) {
    await upstreamResponse.body?.cancel();
    return jsonResponse(
      413,
      {
        error: 'payload_too_large',
        message: `Upstream response exceeded ${MAX_PROXY_BODY_BYTES} bytes limit.`,
      },
      request.method,
    );
  }

  const responseHeaders = buildRelayResponseHeaders(upstreamResponse, parsedContentLength);
  if (request.method === 'HEAD' || EMPTY_BODY_STATUSES.has(upstreamResponse.status) || !upstreamResponse.body) {
    await upstreamResponse.body?.cancel();
    return new Response(null, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  }

  const byteCounter = createByteLimitTransform(`Upstream response exceeded ${MAX_PROXY_BODY_BYTES} bytes limit`);
  return new Response(upstreamResponse.body.pipeThrough(byteCounter), {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

async function handleApiRelayProxy(
  request: Request,
  requestUrl: URL,
  env: ProxyEnv,
  upstreamFetch: FetchLike,
): Promise<Response> {
  const authError = await authorizeProxyRequest(request, env, 'x-proxy-authorization');
  if (authError) {
    await request.body?.cancel();
    return authError;
  }

  const targetResult = validateSingleTargetParam(request, requestUrl);
  if (!targetResult.ok) {
    await request.body?.cancel();
    return targetResult.response;
  }

  return relayToValidatedTarget(request, requestUrl, targetResult.url, env, upstreamFetch);
}

async function handleOpenAiPathProxy(
  request: Request,
  requestUrl: URL,
  env: ProxyEnv,
  upstreamFetch: FetchLike,
): Promise<Response> {
  const authError = await authorizeProxyRequest(request, env, 'x-proxy-authorization');
  if (authError) {
    await request.body?.cancel();
    return authError;
  }

  const targetResult = validateOpenAiPathTarget(request, requestUrl);
  if (!targetResult.ok) {
    await request.body?.cancel();
    return targetResult.response;
  }

  return relayToValidatedTarget(request, requestUrl, targetResult.url, env, upstreamFetch);
}

export async function handleRequest(
  request: Request,
  env: ProxyEnv = {},
  upstreamFetch: FetchLike = fetch,
): Promise<Response> {
  const requestUrl = new URL(request.url);
  if (requestUrl.pathname === '/health') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse(
        405,
        { error: 'method_not_allowed', message: 'Only GET and HEAD methods are supported.' },
        request.method,
        { Allow: 'GET, HEAD' },
      );
    }
    return jsonResponse(200, { status: 'UP' }, request.method);
  }
  if (requestUrl.pathname === '/fetch') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse(
        405,
        { error: 'method_not_allowed', message: 'Only GET and HEAD methods are supported.' },
        request.method,
        { Allow: 'GET, HEAD' },
      );
    }
    return handleFetchProxy(request, requestUrl, env, upstreamFetch);
  }
  if (requestUrl.pathname === '/proxy') {
    if (!RELAY_ALLOWED_METHODS.has(request.method)) {
      return jsonResponse(
        405,
        { error: 'method_not_allowed', message: 'Only GET, HEAD, POST, PUT, PATCH and DELETE methods are supported.' },
        request.method,
        { Allow: 'GET, HEAD, POST, PUT, PATCH, DELETE' },
      );
    }
    return handleApiRelayProxy(request, requestUrl, env, upstreamFetch);
  }
  if (requestUrl.pathname === OPENAI_PATH_PREFIX || requestUrl.pathname.startsWith(`${OPENAI_PATH_PREFIX}/`)) {
    if (!RELAY_ALLOWED_METHODS.has(request.method)) {
      return jsonResponse(
        405,
        { error: 'method_not_allowed', message: 'Only GET, HEAD, POST, PUT, PATCH and DELETE methods are supported.' },
        request.method,
        { Allow: 'GET, HEAD, POST, PUT, PATCH, DELETE' },
      );
    }
    return handleOpenAiPathProxy(request, requestUrl, env, upstreamFetch);
  }

  return jsonResponse(404, { error: 'not_found', message: 'Endpoint not found.' }, request.method);
}

export default {
  fetch(request: Request, env: ProxyEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
