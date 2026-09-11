import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

type OpenApiSchema = {
  $ref?: string;
  type?: string;
  format?: string;
  nullable?: boolean;
  enum?: string[];
  required?: string[];
  items?: OpenApiSchema;
  properties?: Record<string, OpenApiSchema>;
};

type OpenApiDocument = {
  paths: Record<
    string,
    {
      get?: {
        parameters?: Array<{
          name: string;
          required?: boolean;
          schema: OpenApiSchema & { minimum?: number; maximum?: number; default?: number };
        }>;
        responses: Record<
          string,
          {
            content: Record<string, { schema: OpenApiSchema }>;
          }
        >;
      };
    }
  >;
  components: { schemas: Record<string, OpenApiSchema> };
};

function readOpenApi(): OpenApiDocument {
  return JSON.parse(
    readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
  ) as OpenApiDocument;
}

describe('search OpenAPI contract', () => {
  it('publishes query, cursor, and bounded integer limit parameters', () => {
    const operation = readOpenApi().paths['/api/v1/search']?.get;

    expect(operation?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'q', required: true, schema: expect.objectContaining({ type: 'string' }) }),
        expect.objectContaining({
          name: 'cursor',
          required: false,
          schema: expect.objectContaining({ type: 'string' }),
        }),
        expect.objectContaining({
          name: 'limit',
          required: false,
          schema: expect.objectContaining({ type: 'integer', minimum: 1, maximum: 50, default: 20 }),
        }),
      ]),
    );
  });

  it('publishes block-addressable results and RFC9457 validation errors', () => {
    const openapi = readOpenApi();
    const operation = openapi.paths['/api/v1/search']?.get;

    expect(operation?.responses['200']?.content['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/SearchResponseDto',
    });
    expect(operation?.responses['400']?.content['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
    expect(openapi.components.schemas.SearchResponseDto).toMatchObject({
      required: ['items', 'nextCursor'],
      properties: {
        items: { type: 'array', items: { $ref: '#/components/schemas/SearchResultDto' } },
        nextCursor: { type: 'string', nullable: true },
      },
    });
    expect(openapi.components.schemas.SearchResultDto).toMatchObject({
      required: ['documentId', 'title', 'snippet', 'sourceBlockId', 'matchedBy', 'score', 'updatedAt'],
      properties: {
        documentId: { type: 'string', format: 'uuid' },
        sourceBlockId: { type: 'string', nullable: true },
        matchedBy: { type: 'string', enum: ['title', 'tag', 'body'] },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    });
  });
});
