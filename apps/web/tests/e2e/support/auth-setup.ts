import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

export default function setup() {
  // Inherited by every worker, including replacement workers; never reused across runs.
  process.env.DONTSKB_E2E_AUTH_STATE = resolve('test-results', '.auth', `${randomUUID()}.json`);
}
