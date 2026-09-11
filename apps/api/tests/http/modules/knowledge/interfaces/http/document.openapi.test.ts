import { readFileSync } from 'node:fs';

import { CURRENT_CONTENT_SCHEMA_VERSION, SUPPORTED_CONTENT_SCHEMA_VERSIONS } from '@dontskb/editor';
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
  enum?: unknown[];
  example?: unknown;
};

type OpenApiDocument = {
  paths: {
    '/api/v1/documents/trash': {
      get: { responses: Record<string, { content: Record<string, { schema: OpenApiSchema }> }> };
    };
    '/api/v1/documents/{id}/trash': {
      post: {
        requestBody: { content: { 'application/json': { schema: OpenApiSchema } } };
        responses: Record<string, { content: Record<string, { schema: OpenApiSchema }> }>;
      };
    };
    '/api/v1/documents/{id}/restore': {
      post: {
        requestBody: { content: { 'application/json': { schema: OpenApiSchema } } };
        responses: Record<string, { content: Record<string, { schema: OpenApiSchema }> }>;
      };
    };
    '/api/v1/documents/{id}/move': {
      post: {
        requestBody: {
          content: { 'application/json': { schema: OpenApiSchema } };
        };
      };
    };
    '/api/v1/documents/{id}/backlinks': {
      get: {
        responses: Record<
          string,
          {
            content: Record<string, { schema: OpenApiSchema }>;
          }
        >;
      };
    };
  };
  components: { schemas: Record<string, OpenApiSchema> };
};

describe('document OpenAPI contract', () => {
  it('publishes trash as an array and both lifecycle writes as strict revision-checked operations', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    ) as OpenApiDocument;
    expect(openapi.paths['/api/v1/documents/trash'].get.responses['200']?.content['application/json']?.schema).toEqual({
      type: 'array',
      items: { $ref: '#/components/schemas/TrashedDocumentTreeItemDto' },
    });
    for (const path of ['/api/v1/documents/{id}/trash', '/api/v1/documents/{id}/restore'] as const) {
      const operation = openapi.paths[path].post;
      expect(operation.requestBody.content['application/json'].schema).toEqual({
        $ref: '#/components/schemas/DocumentLifecycleDto',
      });
      expect(operation.responses['200']?.content['application/json']?.schema).toEqual({
        $ref: '#/components/schemas/DocumentResponseDto',
      });
    }
    expect(openapi.components.schemas.DocumentLifecycleDto).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['baseRevision'],
      properties: { baseRevision: { type: 'integer', minimum: 1 } },
    });
  });

  it('publishes the runtime move validation constraints', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    ) as OpenApiDocument;
    const requestSchema =
      openapi.paths['/api/v1/documents/{id}/move'].post.requestBody.content['application/json'].schema;
    const schemaName = requestSchema.$ref?.split('/').at(-1);
    const moveSchema = schemaName === undefined ? requestSchema : openapi.components.schemas[schemaName];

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

  it('publishes content schema version enums from the editor package', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    ) as OpenApiDocument;
    const published = Object.entries(openapi.components.schemas)
      .map(([name, schema]) => ({ name, property: schema.properties?.contentSchemaVersion }))
      .filter((entry): entry is { name: string; property: OpenApiSchema } => entry.property?.enum !== undefined);

    expect(published.map(entry => entry.name)).toEqual(
      expect.arrayContaining([
        'CreateDocumentDto',
        'UpdateDocumentDto',
        'DocumentResponseDto',
        'DocumentVersionMetadataDto',
        'DocumentVersionSnapshotDto',
      ]),
    );
    for (const { name, property } of published) {
      expect(property.enum, `${name} publishes a content schema version list of its own`).toEqual([
        ...SUPPORTED_CONTENT_SCHEMA_VERSIONS,
      ]);
      expect(property.example, `${name} publishes a current version of its own`).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
    }
  });
});
