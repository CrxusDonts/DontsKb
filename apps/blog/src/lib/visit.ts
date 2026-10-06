import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';

const visit = new AsyncLocalStorage<string>();
export const withVisit = <T>(visitor: string, run: () => T): T => visit.run(visitor, run);
export const visitorHeaders = () => ({ 'X-DontsKb-Blog-Visitor': visit.getStore() ?? 'health' });

export function internalPeer(value: string) {
  const peer = value.replace(/^::ffff:/, '');
  return (
    Boolean(isIP(peer)) &&
    (peer === '::1' ||
      /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(peer) ||
      /^(?:fc|fd|fe80:)/i.test(peer))
  );
}
