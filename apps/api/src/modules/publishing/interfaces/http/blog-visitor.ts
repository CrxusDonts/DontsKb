import { isIP } from 'node:net';
import type { Request } from 'express';
export function blogVisitor(request: Request): { key: string; health: boolean } {
  const peer = (request.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const trusted =
    peer === '::1' ||
    /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(peer) ||
    /^(?:fc|fd|fe80:)/i.test(peer);
  const value = request.headers['x-dontskb-blog-visitor'];
  // Production exposes the API only through Caddy, which overwrites this header.
  // Astro forwards it through request-local storage; never trust a public peer.
  if (trusted && typeof value === 'string' && value.length <= 64) {
    if (value === 'health') return { key: 'health', health: true };
    if (isIP(value)) return { key: value, health: false };
  }
  return { key: peer || 'unknown', health: false };
}
