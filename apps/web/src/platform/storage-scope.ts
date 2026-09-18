import { getPlatform } from './runtime';

/** Desktop builds share a WebView origin; separate servers must never share drafts. */
export function platformStorageName(name: string): string {
  const platform = getPlatform();
  return platform.kind === 'desktop' ? `${name}:${encodeURIComponent(platform.apiOrigin)}` : name;
}
