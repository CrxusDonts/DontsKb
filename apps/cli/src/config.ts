import { normalizeBaseUrl as normalizeSdkBaseUrl } from '@dontskb/sdk';
import { CliError } from './errors.js';

export function normalizeBaseUrl(value: string): string {
  try {
    return normalizeSdkBaseUrl(value);
  } catch {
    throw new CliError('usage', `Invalid server URL: ${value}`);
  }
}
