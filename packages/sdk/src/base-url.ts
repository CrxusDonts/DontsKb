import { SdkError } from './errors.js';

export function normalizeBaseUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error();
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    throw new SdkError('invalid_input', 'baseUrl must be an HTTP(S) URL without credentials, query or fragment.');
  }
}
