import createClient from 'openapi-fetch';

import type { paths } from './schema.js';

export function createApiClient(baseUrl: string, fetch?: typeof globalThis.fetch) {
  return fetch === undefined
    ? createClient<paths>({ baseUrl })
    : createClient<paths>({ baseUrl, fetch });
}
