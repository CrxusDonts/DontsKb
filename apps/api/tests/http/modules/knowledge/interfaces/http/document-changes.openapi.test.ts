import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('document changes generated contract', () => {
  it('publishes seven typed operations and preview/read result boundaries', () => {
    const api = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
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
