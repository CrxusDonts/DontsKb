import { z } from 'zod';

export function parseDocumentUrl(value: unknown, appOrigin?: string): { documentId: string; url: URL } | null {
  if (typeof value !== 'string' || (!value.startsWith('/documents/') && !(appOrigin && /^https?:\/\//i.test(value))))
    return null;
  try {
    const origin = new URL(appOrigin ?? 'https://local.invalid').origin;
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password || !['http:', 'https:'].includes(url.protocol))
      return null;
    const id = /^\/documents\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (!id || !z.uuid().safeParse(id).success) return null;
    return { documentId: id.toLowerCase(), url };
  } catch {
    return null;
  }
}

/** Recognize page links on this server without turning foreign URLs into local routes. */
export function documentLinkTarget(value: string, appOrigin?: string): { documentId: string; block?: string } | null {
  const parsed = parseDocumentUrl(value, appOrigin);
  if (!parsed) return null;
  const { documentId, url } = parsed;
  if ([...url.searchParams.keys()].some(key => key !== 'block')) return null;
  try {
    const block =
      url.searchParams.get('block') ??
      (url.hash.startsWith('#block-') ? decodeURIComponent(url.hash.slice(7)) : undefined);
    if (block && (block.length > 256 || /[\u0000-\u001f\u007f]/.test(block))) return null;
    return { documentId, ...(block ? { block } : {}) };
  } catch {
    return null;
  }
}
