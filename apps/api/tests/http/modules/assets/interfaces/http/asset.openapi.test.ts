import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

type Schema = {
  $ref?: string;
  type?: string;
  format?: string;
  required?: string[];
  properties?: Record<string, Schema>;
};

type OpenApiDocument = {
  paths: Record<string, Record<string, {
    requestBody?: { content: Record<string, { schema: Schema }> };
    responses: Record<string, { content: Record<string, { schema: Schema }> }>;
  }>>;
  components: { schemas: Record<string, Schema> };
};

describe('asset OpenAPI contract', () => {
  it('publishes multipart upload and metadata without an internal storage key', () => {
    const openapi = JSON.parse(readFileSync(
      new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url),
      'utf8',
    )) as OpenApiDocument;
    const upload = openapi.paths['/api/v1/assets']?.post;
    const metadata = openapi.components.schemas.AssetResponseDto;

    expect(upload?.requestBody?.content['multipart/form-data']?.schema).toEqual({
      $ref: '#/components/schemas/UploadAssetDto',
    });
    expect(upload?.responses['201']?.content['application/json']?.schema).toEqual({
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

  it('publishes authenticated binary content and RFC9457 errors', () => {
    const openapi = JSON.parse(readFileSync(
      new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url),
      'utf8',
    )) as OpenApiDocument;
    const content = openapi.paths['/api/v1/assets/{id}/content']?.get;

    expect(content?.responses['200']?.content['application/octet-stream']?.schema).toEqual({
      type: 'string',
      format: 'binary',
    });
    expect(content?.responses['404']?.content['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/AssetProblemDetailsDto',
    });
  });
});
