/** Recognize page links on this server without turning foreign URLs into local routes. */
export function documentLinkTarget(value: string, appOrigin?: string): { documentId: string; block?: string } | null {
  if (!value.startsWith('/documents/') && !appOrigin) return null;
  try {
    const origin = new URL(appOrigin ?? 'https://local.invalid').origin;
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password || !['http:', 'https:'].includes(url.protocol)) {
      return null;
    }
    const match = /^\/documents\/([a-zA-Z0-9-]+)\/?$/.exec(url.pathname);
    if (!match || [...url.searchParams.keys()].some(key => key !== 'block')) return null;
    const block =
      url.searchParams.get('block') ??
      (url.hash.startsWith('#block-') ? decodeURIComponent(url.hash.slice(7)) : undefined);
    if (block && (block.length > 256 || /[\u0000-\u001f\u007f]/.test(block))) return null;
    return { documentId: match[1]!, ...(block ? { block } : {}) };
  } catch {
    return null;
  }
}
