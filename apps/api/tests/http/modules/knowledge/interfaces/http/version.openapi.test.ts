import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type OpenApiDocument = {
  paths: Record<
    string,
    Record<
      string,
      {
        parameters?: Array<{ name: string; in: string; required: boolean; schema: Record<string, unknown> }>;
        responses: Record<string, { content?: Record<string, { schema: Record<string, unknown> }> }>;
      }
    >
  >;
  components: { schemas: Record<string, Record<string, unknown>> };
};

describe('document version OpenAPI contract', () => {
  it('publishes pagination, checkpoint and full restore response contracts', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    ) as OpenApiDocument;
    const collection = openapi.paths['/api/v1/documents/{id}/versions']!;
    const restore = openapi.paths['/api/v1/documents/{id}/versions/{versionId}/restore']!.post!;

    expect(collection.get!.parameters).toEqual(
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
    expect(collection.post!.responses['201']!.content!['application/json']!.schema).toEqual({
      $ref: '#/components/schemas/DocumentVersionMetadataDto',
    });
    expect(restore.responses['200']!.content!['application/json']!.schema).toEqual({
      $ref: '#/components/schemas/DocumentResponseDto',
    });
    expect(openapi.components.schemas.DocumentVersionSnapshotDto).toMatchObject({
      required: expect.arrayContaining(['id', 'documentId', 'title', 'content', 'revision', 'createdAt']),
    });
  });
});
