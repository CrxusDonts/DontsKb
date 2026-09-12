import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request } from 'node:https';
import { Readable } from 'node:stream';

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a = 0, b = 0] = address.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || b === 2)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0)
    );
  }
  // Only globally routable unicast IPv6; reject translation/documentation ranges.
  const [first, second = '0'] = address.toLowerCase().split(':');
  const special2001 = first === '2001' && (Number.parseInt(second || '0', 16) < 0x200 || second === 'db8');
  return isIP(address) === 6 && /^[23]/i.test(address) && !special2001 && first !== '2002';
}
export async function resolvePublicEndpoint(input: string | URL) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash)
    throw new Error('Provider endpoint requires public HTTPS');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(hostname)
    ? [{ address: hostname, family: isIP(hostname) }]
    : process.env.AI_PROVIDER_DNS_MODE === 'cloudflare'
      ? await publicDns(hostname)
      : await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(item => !isPublicAddress(item.address)))
    throw new Error('Provider endpoint is not public');
  return { url, address: addresses[0]! };
}
/** DNS is resolved once and pinned for TLS, preserving hostname certificate verification. Redirects are never followed. */
export async function safeProviderFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const { url, address } = await resolvePublicEndpoint(input);
  if (init.body !== undefined && init.body !== null && typeof init.body !== 'string')
    throw new Error('Provider body must be serialized JSON');
  const headers = Object.fromEntries(new Headers(init.headers));
  delete headers.host;
  return new Promise<Response>((resolve, reject) => {
    const req = request(
      url,
      {
        method: init.method ?? 'GET',
        headers,
        ...(init.signal ? { signal: init.signal } : {}),
        lookup: (_hostname, options, callback) => {
          if (typeof options === 'object' && options.all) callback(null, [address]);
          else callback(null, address.address, address.family);
        },
      },
      incoming => {
        const status = incoming.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          incoming.destroy();
          reject(new Error('Provider redirects are not allowed'));
          return;
        }
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(incoming.headers))
          if (value !== undefined) responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value);
        resolve(
          new Response(
            status === 204 || status === 304 || init.method === 'HEAD'
              ? null
              : (Readable.toWeb(incoming) as ReadableStream<Uint8Array>),
            { status, headers: responseHeaders },
          ),
        );
      },
    );
    req.setTimeout(120_000, () => req.destroy(new Error('Provider request timed out')));
    req.on('error', () => reject(new Error('Provider request failed')));
    req.end(init.body ?? undefined);
  });
}

/** Optional DoH resolver for local proxies that replace system DNS with fake IPs.
 * The resolver origin is fixed; no credentials or request payload are sent here.
 */
async function publicDns(hostname: string): Promise<{ address: string; family: number }[]> {
  const endpoint = new URL('https://cloudflare-dns.com/dns-query');
  endpoint.searchParams.set('name', hostname);
  endpoint.searchParams.set('type', 'A');
  const response = await fetch(endpoint, {
    headers: { accept: 'application/dns-json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Public DNS unavailable');
  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null || !('Answer' in body) || !Array.isArray(body.Answer))
    throw new Error('Public DNS unavailable');
  return body.Answer.flatMap((entry: unknown) => {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('type' in entry) ||
      entry.type !== 1 ||
      !('data' in entry) ||
      typeof entry.data !== 'string'
    )
      return [];
    return [{ address: entry.data, family: 4 }];
  });
}
