import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type OpenApiSecurityScheme = {
  type?: string;
  scheme?: string;
  bearerFormat?: string;
  description?: string;
};

type OpenApiDocument = {
  components: {
    securitySchemes: Record<string, OpenApiSecurityScheme>;
  };
};

describe('authentication OpenAPI contract', () => {
  it('distinguishes JWT access tokens from opaque refresh credentials', () => {
    const openapi = JSON.parse(readFileSync(
      new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url),
      'utf8',
    )) as OpenApiDocument;

    expect(openapi.components.securitySchemes.bearer).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
    expect(openapi.components.securitySchemes.refreshToken).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'opaque',
      description: 'Opaque refresh credential; use only for refresh and logout.',
    });
  });
});
