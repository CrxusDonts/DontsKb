import { CliError } from './errors.js';
export function normalizeBaseUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error();
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    throw new CliError('usage', `Invalid server URL: ${value}`);
  }
}
