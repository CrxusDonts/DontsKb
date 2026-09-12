import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

type OpenApiSchema = {
  $ref?: string;
  type?: string;
  additionalProperties?: boolean;
  required?: string[];
  items?: OpenApiSchema;
  properties?: Record<string, OpenApiSchema>;
};

type OpenApiOperation = {
  requestBody?: {
    content: { 'application/json': { schema: OpenApiSchema } };
  };
  responses: Record<
    string,
    {
      content: Record<string, { schema: OpenApiSchema }>;
    }
  >;
};

type OpenApiDocument = {
  paths: Record<string, { get?: OpenApiOperation; put?: OpenApiOperation }>;
  components: { schemas: Record<string, OpenApiSchema> };
};

function readOpenApi(): OpenApiDocument {
  return JSON.parse(
    readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
  ) as OpenApiDocument;
}

describe('tag OpenAPI contract', () => {
  it('publishes all workspace and document tag operations', () => {
    const openapi = readOpenApi();

    expect(openapi.paths['/api/v1/tags']?.get?.responses['200']?.content['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/TagListResponseDto',
    });
    expect(
      openapi.paths['/api/v1/documents/{id}/tags']?.get?.responses['200']?.content['application/json']?.schema,
    ).toEqual({ $ref: '#/components/schemas/TagListResponseDto' });
    expect(
      openapi.paths['/api/v1/documents/{id}/tags']?.put?.responses['200']?.content['application/json']?.schema,
    ).toEqual({ $ref: '#/components/schemas/TagListResponseDto' });
  });

  it('publishes the strict replacement body and RFC9457 errors', () => {
    const openapi = readOpenApi();
    const replace = openapi.paths['/api/v1/documents/{id}/tags']?.put;
    const requestSchema = replace?.requestBody?.content['application/json'].schema;
    const schemaName = requestSchema?.$ref?.split('/').at(-1);
    const resolved = schemaName === undefined ? requestSchema : openapi.components.schemas[schemaName];

    expect(resolved).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['names'],
      properties: {
        names: { type: 'array', items: { type: 'string' } },
      },
    });
    expect(replace?.responses['400']?.content['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
    expect(replace?.responses['404']?.content['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
  });

  it('publishes tag fields used by the properties editor', () => {
    const openapi = readOpenApi();

    expect(openapi.components.schemas.TagDto).toMatchObject({
      required: ['id', 'name', 'normalizedName'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        normalizedName: { type: 'string' },
      },
    });
  });
});
