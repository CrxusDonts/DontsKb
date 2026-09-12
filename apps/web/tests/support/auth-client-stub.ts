import { vi } from 'vitest';

export function authClientStub() {
  return {
    authenticatedFetch: vi.fn(() => new Promise(() => {})),
    authSession: { subscribe: () => () => {} },
  };
}
