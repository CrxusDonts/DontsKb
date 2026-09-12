import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';

import { PreviewFetchError, type WebFetcher } from '../application/capture-preview-ports';

export { PreviewFetchError } from '../application/capture-preview-ports';
export interface TransportResponse {
  status: number;
  headers: Record<string, string | undefined>;
  body: AsyncIterable<Uint8Array>;
  dispose(): void;
}
export interface TransportRequest {
  url: URL;
  address: string;
  hostname: string;
  servername: string;
  headers: Record<string, string>;
  signal: AbortSignal;
  connectTimeoutMs: number;
}
export type SafeTransport = (request: TransportRequest) => Promise<TransportResponse>;
const MAX_BYTES = 2 * 1024 * 1024;
const redirects = new Set([301, 302, 303, 307, 308]);

/** Resolve once per hop; the transport never asks DNS for another address. */
export const nodeSafeTransport: SafeTransport = input =>
  new Promise((resolve, reject) => {
    const request = (input.url.protocol === 'https:' ? httpsRequest : httpRequest)(input.url, {
      hostname: input.hostname,
      servername: isIP(input.hostname) ? '' : input.servername,
      agent: false,
      headers: input.headers,
      signal: input.signal,
      lookup: (_hostname, options, callback) => {
        const address = { address: input.address, family: isIP(input.address) };
        if (options.all) callback(null, [address]);
        else callback(null, address.address, address.family);
      },
    });
    const connectController = new AbortController();
    const abortConnect = () => request.destroy(new PreviewFetchError('network_error'));
    connectController.signal.addEventListener('abort', abortConnect, { once: true });
    const timer = setTimeout(() => connectController.abort(), input.connectTimeoutMs);
    const clearConnect = () => {
      clearTimeout(timer);
      connectController.signal.removeEventListener('abort', abortConnect);
    };
    request.once('socket', socket =>
      socket.once(input.url.protocol === 'https:' ? 'secureConnect' : 'connect', clearConnect),
    );
    request.once('close', clearConnect);
    request.once('error', reject);
    request.once('response', response => {
      clearConnect();
      const headers: Record<string, string | undefined> = {};
      for (const [key, value] of Object.entries(response.headers))
        headers[key] = Array.isArray(value) ? value.join(', ') : value;
      resolve({ status: response.statusCode ?? 0, headers, body: response, dispose: () => response.destroy() });
    });
    request.end();
  });

function publicAddress(address: string): boolean {
  if (!isIP(address)) return false;
  // IPv4-mapped IPv6 is checked as IPv4; transition, reserved and special-use ranges fail closed.
  return ipaddr.process(address).range() === 'unicast';
}
function parseTarget(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PreviewFetchError('blocked_target');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new PreviewFetchError('blocked_target');
  url.hash = '';
  return url;
}
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
export class SafeWebFetcher implements WebFetcher {
  private readonly resolver: (hostname: string) => Promise<string[]>;
  private readonly transport: SafeTransport;
  constructor(options: { resolver?: (hostname: string) => Promise<string[]>; transport?: SafeTransport } = {}) {
    this.resolver =
      options.resolver ??
      (async hostname => (await lookup(hostname, { all: true, verbatim: true })).map(row => row.address));
    this.transport = options.transport ?? nodeSafeTransport;
  }
  async fetchHtml(value: string, callerSignal: AbortSignal): Promise<{ html: string; url: string }> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 15000);
    const signal = AbortSignal.any([callerSignal, timeout.signal]);
    try {
      let url = parseTarget(value);
      for (let hop = 0; ; hop++) {
        signal.throwIfAborted();
        const hostname = url.hostname.replace(/^\[|\]$/g, '');
        const addresses = isIP(hostname) ? [hostname] : await abortable(this.resolver(hostname), signal);
        if (!addresses.length || !addresses.every(publicAddress)) throw new PreviewFetchError('blocked_target');
        const response = await abortable(
          this.transport({
            url,
            hostname,
            servername: hostname,
            address: addresses[0]!,
            signal,
            connectTimeoutMs: 3000,
            headers: {
              accept: 'text/html, application/xhtml+xml',
              'accept-encoding': 'identity',
              'user-agent': 'DontsKb-Preview/1.0',
            },
          }),
          signal,
        );
        try {
          if (redirects.has(response.status)) {
            if (hop >= 5) throw new PreviewFetchError('too_many_redirects');
            if (!response.headers.location) throw new PreviewFetchError('http_4xx');
            try {
              url = parseTarget(new URL(response.headers.location, url).href);
            } catch {
              throw new PreviewFetchError('blocked_target');
            }
            continue;
          }
          if (response.status >= 500) throw new PreviewFetchError('http_5xx');
          if (response.status < 200 || response.status >= 300) throw new PreviewFetchError('http_4xx');
          if (
            !/^(text\/html|application\/xhtml\+xml)(?:\s*;|\s*$)/i.test(response.headers['content-type'] ?? '') ||
            (response.headers['content-encoding'] && response.headers['content-encoding'].toLowerCase() !== 'identity')
          )
            throw new PreviewFetchError('non_html');
          if (Number(response.headers['content-length']) > MAX_BYTES) throw new PreviewFetchError('too_large');
          let size = 0;
          const chunks: Uint8Array[] = [];
          const iterator = response.body[Symbol.asyncIterator]();
          for (;;) {
            const chunk = await abortable(iterator.next(), signal);
            if (chunk.done) break;
            size += chunk.value.byteLength;
            if (size > MAX_BYTES) throw new PreviewFetchError('too_large');
            chunks.push(chunk.value);
          }
          return { html: Buffer.concat(chunks).toString('utf8'), url: url.href };
        } finally {
          response.dispose();
        }
      }
    } catch (error) {
      if (callerSignal.aborted) throw callerSignal.reason;
      if (error instanceof PreviewFetchError) throw error;
      throw new PreviewFetchError('network_error');
    } finally {
      clearTimeout(timer);
    }
  }
}
