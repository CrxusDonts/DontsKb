import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

type OpenApiSchema = {
  $ref?: string;
  type?: string;
  minimum?: number;
  additionalProperties?: boolean;
  nullable?: boolean;
  format?: string;
  required?: string[];
  items?: OpenApiSchema;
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
    '/api/v1/documents/{id}/backlinks': {
      get: {
        responses: Record<string, {
          content: Record<string, { schema: OpenApiSchema }>;
        }>;
      };
    };
  };
  components: { schemas: Record<string, OpenApiSchema> };
};

describe('document OpenAPI contract', () => {
  it('publishes the runtime move validation constraints', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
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

  it('publishes the backlink response and RFC9457 error contracts', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    ) as OpenApiDocument;
    const operation = openapi.paths['/api/v1/documents/{id}/backlinks'].get;

    expect(operation.responses['200']?.content['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/BacklinkResponseDto',
    });
    expect(operation.responses['400']?.content['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
    expect(operation.responses['404']?.content['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
    expect(openapi.components.schemas.BacklinkResponseDto).toMatchObject({
      required: ['items'],
      properties: {
        items: { type: 'array', items: { $ref: '#/components/schemas/BacklinkDto' } },
      },
    });
    expect(openapi.components.schemas.BacklinkDto).toMatchObject({
      required: ['sourceDocumentId', 'sourceTitle', 'sourceBlockId', 'targetBlockId'],
      properties: {
        sourceDocumentId: { type: 'string', format: 'uuid' },
        sourceTitle: { type: 'string' },
        sourceBlockId: { type: 'string' },
        targetBlockId: { type: 'string', nullable: true },
      },
    });
  });
});
