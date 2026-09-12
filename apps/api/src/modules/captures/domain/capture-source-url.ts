/** Derived display/search values. Never replaces the authoritative source string. */
export function captureSourceUrlProjection(source: string | null): { hostname: string; displayUrl: string } | null {
  if (source === null) return null;
  try {
    const url = new URL(source);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) return null;
    return { hostname: url.hostname, displayUrl: `${url.origin}${url.pathname}` };
  } catch {
    return null;
  }
}

/** null = no source; empty string = a legacy source that cannot be projected. */
export function captureSourceHostname(source: string | null): string | null {
  return source === null ? null : (captureSourceUrlProjection(source)?.hostname ?? '');
}
