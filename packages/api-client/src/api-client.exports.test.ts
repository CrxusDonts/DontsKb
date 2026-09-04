import { describe, expect, it } from 'vitest';

import { createApiClient } from '@dontskb/api-client';

describe('@dontskb/api-client', () => {
  it('exports its configured client factory by package name', () => {
    const client = createApiClient('https://api.example.test');

    expect(client.GET).toBeTypeOf('function');
  });
});
