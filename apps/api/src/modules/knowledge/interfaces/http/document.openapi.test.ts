import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

type OpenApiSchema = {
  $ref?: string;
  type?: string;
  minimum?: number;
  additionalProperties?: boolean;
  properties?: Record<string, OpenApiSchema>;
};

type OpenApiDocument = {
  paths: {
    '/api/v1/documents/{id}/move': {
      post: {
        requestBody: {
          content: { 'application/json': { schema: OpenApiSchema } };
        };
      };
    };
  };
  components: { schemas: Record<string, OpenApiSchema> };
};

describe('document OpenAPI contract', () => {
  it('publishes the runtime move validation constraints', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    ) as OpenApiDocument;
    const requestSchema = openapi.paths['/api/v1/documents/{id}/move']
      .post.requestBody.content['application/json'].schema;
    const schemaName = requestSchema.$ref?.split('/').at(-1);
    const moveSchema = schemaName === undefined
      ? requestSchema
      : openapi.components.schemas[schemaName];

    expect(moveSchema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      properties: {
        baseRevision: { type: 'integer', minimum: 1 },
      },
    });
  });
});
