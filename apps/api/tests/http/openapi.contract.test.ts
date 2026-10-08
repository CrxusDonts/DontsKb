import { readFileSync } from 'node:fs';

import { CURRENT_CONTENT_SCHEMA_VERSION, SUPPORTED_CONTENT_SCHEMA_VERSIONS } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

type OpenApiSchema = {
  $ref?: string;
  type?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
  default?: unknown;
  additionalProperties?: boolean;
  nullable?: boolean;
  enum?: unknown[];
  example?: unknown;
  required?: string[];
  items?: OpenApiSchema;
  oneOf?: OpenApiSchema[];
  properties?: Record<string, OpenApiSchema>;
};

type OpenApiSecurityScheme = {
  type?: string;
  scheme?: string;
  bearerFormat?: string;
  description?: string;
};

type OpenApiOperation = {
  parameters?: Array<{ name: string; in: string; required?: boolean; schema?: OpenApiSchema }>;
  requestBody?: { content: Record<string, { schema: OpenApiSchema }> };
  responses: Record<
    string,
    { content?: Record<string, { schema: OpenApiSchema }>; headers?: Record<string, { schema: OpenApiSchema }> }
  >;
};

type OpenApiDocument = {
  security?: Array<Record<string, string[]>>;
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: {
    securitySchemes: Record<string, OpenApiSecurityScheme>;
    schemas: Record<string, OpenApiSchema>;
  };
};

function readOpenApi(): OpenApiDocument {
  return JSON.parse(
    readFileSync(new URL('../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
  ) as OpenApiDocument;
}

describe('authentication OpenAPI contract', () => {
  it('distinguishes JWT access tokens from opaque refresh credentials', () => {
    const openapi = readOpenApi();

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

describe('Agent OpenAPI contract', () => {
  it('publishes Problem Details for every Agent operation', () => {
    const openapi = readOpenApi();
    const operations = Object.entries(openapi.paths)
      .filter(([path]) => path.startsWith('/api/v1/agent/'))
      .flatMap(([, methods]) => Object.values(methods));

    expect(operations.length).toBeGreaterThan(0);
    for (const operation of operations) {
      for (const status of ['400', '401', '404', '409']) {
        expect(operation.responses[status]?.content?.['application/problem+json']?.schema).toEqual({
          $ref: '#/components/schemas/AgentProblemDetailsDto',
        });
      }
    }
  });
});

describe('document OpenAPI contract', () => {
  it('publishes trash as an array and both lifecycle writes as strict revision-checked operations', () => {
    const openapi = readOpenApi();
    expect(
      openapi.paths['/api/v1/documents/trash']?.get?.responses['200']?.content?.['application/json']?.schema,
    ).toEqual({
      type: 'array',
      items: { $ref: '#/components/schemas/TrashedDocumentTreeItemDto' },
    });
    for (const path of ['/api/v1/documents/{id}/trash', '/api/v1/documents/{id}/restore'] as const) {
      const operation = openapi.paths[path]?.post;
      expect(operation?.requestBody?.content['application/json']?.schema).toEqual({
        $ref: '#/components/schemas/DocumentLifecycleDto',
      });
      expect(operation?.responses['200']?.content?.['application/json']?.schema).toEqual({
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
    const openapi = readOpenApi();
    const requestSchema =
      openapi.paths['/api/v1/documents/{id}/move']?.post?.requestBody?.content['application/json']?.schema;
    const schemaName = requestSchema?.$ref?.split('/').at(-1);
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
    const openapi = readOpenApi();
    const operation = openapi.paths['/api/v1/documents/{id}/backlinks']?.get;

    expect(operation?.responses['200']?.content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/BacklinkResponseDto',
    });
    expect(operation?.responses['400']?.content?.['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
    expect(operation?.responses['404']?.content?.['application/problem+json']?.schema).toEqual({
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
    const openapi = readOpenApi();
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

describe('document changes generated contract', () => {
  it('publishes seven typed operations and preview/read result boundaries', () => {
    const api = JSON.parse(
      readFileSync(new URL('../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    );
    const operations = api.components.schemas.DocumentChangeDto.properties.operations;
    expect(operations).toMatchObject({ type: 'array', minItems: 0, maxItems: 100 });
    expect(
      operations.items.oneOf.map((item: { properties: { type: { enum: string[] } } }) => item.properties.type.enum[0]),
    ).toEqual([
      'insertBlocks',
      'replaceBlockContent',
      'updateBlockAttributes',
      'moveBlocks',
      'deleteBlocks',
      'replaceImage',
      'replaceDiagram',
    ]);
    expect(operations.items.oneOf[0].properties.blocks).toMatchObject({
      minItems: 1,
      items: { $ref: '#/components/schemas/ContentBlockDto' },
    });
    expect(operations.items.oneOf[1].properties.content.items).toEqual({
      $ref: '#/components/schemas/ContentBlockDto',
    });
    expect(api.components.schemas.ContentBlockDto.properties.content.items).toEqual({
      $ref: '#/components/schemas/ContentBlockDto',
    });
    expect(api.components.schemas.DocumentBlockDto.properties.block).toEqual({
      $ref: '#/components/schemas/ContentBlockDto',
    });
    expect(
      api.paths['/api/v1/documents/{id}/changes/preview'].post.responses['200'].content['application/json'].schema,
    ).toEqual({ $ref: '#/components/schemas/DocumentChangeResponseDto' });
    expect(api.paths['/api/v1/documents/{id}/changes'].post.responses['409']).toBeDefined();
    expect(api.paths['/api/v1/documents/{id}/blocks'].get.parameters).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'blockId', required: false })]),
    );
    expect(api.components.schemas.DocumentBlocksResponseDto.required).toContain('contentSchemaVersion');
  });
});

describe('document version OpenAPI contract', () => {
  it('publishes pagination, checkpoint and full restore response contracts', () => {
    const openapi = readOpenApi();
    const collection = openapi.paths['/api/v1/documents/{id}/versions'];
    const restore = openapi.paths['/api/v1/documents/{id}/versions/{versionId}/restore']?.post;

    expect(collection?.get?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'cursor', in: 'query', required: false }),
        expect.objectContaining({
          name: 'limit',
          in: 'query',
          required: false,
          schema: expect.objectContaining({ default: 20, maximum: 100 }),
        }),
      ]),
    );
    expect(collection?.post?.responses['201']?.content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/DocumentVersionMetadataDto',
    });
    expect(restore?.responses['200']?.content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/DocumentResponseDto',
    });
    expect(openapi.components.schemas.DocumentVersionSnapshotDto).toMatchObject({
      required: expect.arrayContaining(['id', 'documentId', 'title', 'content', 'revision', 'createdAt']),
    });
  });
});

describe('tag OpenAPI contract', () => {
  it('publishes all workspace and document tag operations', () => {
    const openapi = readOpenApi();

    expect(openapi.paths['/api/v1/tags']?.get?.responses['200']?.content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/TagListResponseDto',
    });
    expect(
      openapi.paths['/api/v1/documents/{id}/tags']?.get?.responses['200']?.content?.['application/json']?.schema,
    ).toEqual({ $ref: '#/components/schemas/TagListResponseDto' });
    expect(
      openapi.paths['/api/v1/documents/{id}/tags']?.put?.responses['200']?.content?.['application/json']?.schema,
    ).toEqual({ $ref: '#/components/schemas/TagListResponseDto' });
  });

  it('publishes the strict replacement body and RFC9457 errors', () => {
    const openapi = readOpenApi();
    const replace = openapi.paths['/api/v1/documents/{id}/tags']?.put;
    const requestSchema = replace?.requestBody?.content['application/json']?.schema;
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
    expect(replace?.responses['400']?.content?.['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
    expect(replace?.responses['404']?.content?.['application/problem+json']?.schema).toEqual({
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

    expect(operation?.responses['200']?.content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/SearchResponseDto',
    });
    expect(operation?.responses['400']?.content?.['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/ProblemDetailsDto',
    });
    expect(openapi.components.schemas.SearchResponseDto).toMatchObject({
      required: ['items', 'nextCursor'],
      properties: {
        items: {
          type: 'array',
          items: {
            oneOf: [
              { $ref: '#/components/schemas/SearchResultDto' },
              { $ref: '#/components/schemas/CaptureSearchResultDto' },
            ],
            discriminator: { propertyName: 'type' },
          },
        },
        nextCursor: { type: 'string', nullable: true },
      },
    });
    expect(openapi.components.schemas.SearchResultDto).toMatchObject({
      required: ['type', 'documentId', 'title', 'snippet', 'sourceBlockId', 'matchedBy', 'score', 'updatedAt'],
      properties: {
        documentId: { type: 'string', format: 'uuid' },
        sourceBlockId: { type: 'string', nullable: true },
        matchedBy: { type: 'string', enum: ['title', 'tag', 'body'] },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    });
  });
});

describe('asset OpenAPI contract', () => {
  it('publishes multipart upload and metadata without an internal storage key', () => {
    const openapi = readOpenApi();
    const upload = openapi.paths['/api/v1/assets']?.post;
    const metadata = openapi.components.schemas.AssetResponseDto;

    expect(upload?.requestBody?.content['multipart/form-data']?.schema).toEqual({
      $ref: '#/components/schemas/UploadAssetDto',
    });
    expect(upload?.responses['201']?.content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/AssetResponseDto',
    });
    expect(metadata).toMatchObject({
      required: ['id', 'filename', 'mimeType', 'size', 'sha256', 'createdAt'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        filename: { type: 'string' },
        mimeType: { type: 'string' },
        size: { type: 'number' },
        sha256: { type: 'string' },
        createdAt: { type: 'string', format: 'date-time' },
      },
    });
    expect(metadata?.properties).not.toHaveProperty('storageKey');
  });

  it('publishes direct upload lifecycle, capability and bounded access contracts', () => {
    const openapi = readOpenApi();
    expect(
      openapi.paths['/api/v1/assets/config']?.get?.responses['200']?.content?.['application/json']?.schema,
    ).toEqual({
      $ref: '#/components/schemas/AssetStorageConfigDto',
    });
    expect(
      openapi.paths['/api/v1/assets/uploads']?.post?.responses['201']?.content?.['application/json']?.schema,
    ).toEqual({ $ref: '#/components/schemas/AssetUploadGrantDto' });
    expect(
      openapi.paths['/api/v1/assets/uploads/{id}/complete']?.post?.responses['200']?.content?.['application/json']
        ?.schema,
    ).toEqual({ $ref: '#/components/schemas/AssetResponseDto' });
    expect(
      openapi.paths['/api/v1/assets/access']?.post?.responses['200']?.content?.['application/json']?.schema,
    ).toEqual({ $ref: '#/components/schemas/AssetAccessBatchDto' });
    expect(openapi.components.schemas.AssetAccessRequestDto?.properties?.assetIds).toMatchObject({
      type: 'array',
      maxItems: 100,
    });
    expect(openapi.components.schemas.AssetUploadGrantDto?.required).toEqual([
      'assetId',
      'uploadUrl',
      'method',
      'headers',
      'expiresAt',
    ]);
  });

  it('publishes authenticated binary content and RFC9457 errors', () => {
    const openapi = readOpenApi();
    const content = openapi.paths['/api/v1/assets/{id}/content']?.get;

    expect(content?.responses['200']?.content?.['application/octet-stream']?.schema).toEqual({
      type: 'string',
      format: 'binary',
    });
    expect(content?.responses['404']?.content?.['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/AssetProblemDetailsDto',
    });
  });
});

describe('selected document export OpenAPI contract', () => {
  it('publishes the strict selection body, authenticated ZIP, and bounded failures', () => {
    const openapi = readOpenApi();
    const operation = openapi.paths['/api/v1/exports/documents']?.post;

    expect(openapi.paths['/api/v1/exports/workspace']).toBeUndefined();
    expect(operation?.requestBody?.content['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/DocumentExportDto',
    });
    expect(openapi.components.schemas.DocumentExportDto).toMatchObject({
      additionalProperties: false,
      required: ['documentIds'],
      properties: {
        documentIds: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true },
        includeDescendants: { type: 'boolean', default: false },
      },
    });
    expect(operation?.responses['200']?.content?.['application/zip']?.schema).toEqual({
      type: 'string',
      format: 'binary',
    });
    expect(operation?.responses['200']?.headers).toMatchObject({
      'Cache-Control': { schema: { type: 'string', example: 'no-store' } },
      'Content-Disposition': {
        schema: { type: 'string', example: 'attachment; filename="dontskb-export-2026-09-07.zip"' },
      },
    });
    for (const status of ['400', '404', '413']) {
      expect(operation?.responses[status]?.content?.['application/problem+json']?.schema).toEqual({
        $ref: '#/components/schemas/ExportProblemDetailsDto',
      });
    }
    expect(openapi.security).toEqual([{ bearer: [] }]);
  });
});

it('publishes unified search scopes and a numeric capture limit', () => {
  const openapi = readOpenApi();
  expect(openapi.paths['/api/v1/captures']?.get?.parameters).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'limit',
        schema: expect.objectContaining({ type: 'integer', minimum: 1, maximum: 50 }),
      }),
    ]),
  );
  expect(openapi.paths['/api/v1/search']?.get?.parameters).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'scope',
        schema: expect.objectContaining({ enum: ['documents', 'captures', 'all'] }),
      }),
    ]),
  );
  expect(openapi.components.schemas.CaptureSearchResultDto).toMatchObject({
    properties: { type: { enum: ['capture'] }, captureId: { type: 'string', format: 'uuid' } },
  });
});

it('documents additive conversation purpose and optional history groups without allowing internal capture creation', () => {
  const openapi = readOpenApi();
  const conversation = openapi.components.schemas.AgentConversationDto!;
  expect(conversation.properties?.purpose?.enum).toEqual(['chat', 'blog_metadata', 'capture_enrichment']);
  expect(conversation.required).not.toContain('purpose');
  const create = openapi.components.schemas.CreateAgentConversationDto!;
  expect(create.properties?.purpose?.enum).toEqual(['chat', 'blog_metadata']);
  expect(create.required).not.toContain('purpose');
  const group = openapi.paths['/api/v1/agent/conversations']?.get?.parameters?.find(
    parameter => parameter.name === 'group',
  );
  expect(group).toMatchObject({ required: false, in: 'query', schema: { enum: ['chat', 'tasks'] } });
});
