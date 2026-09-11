import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

describe('selected document export OpenAPI contract', () => {
  it('publishes the strict selection body, authenticated ZIP, and bounded failures', () => {
    const openapi = JSON.parse(
      readFileSync(new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    );
    const operation = openapi.paths['/api/v1/exports/documents']?.post;

    expect(openapi.paths['/api/v1/exports/workspace']).toBeUndefined();
    expect(operation.requestBody.content['application/json'].schema).toEqual({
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
    expect(operation.responses['200'].content['application/zip'].schema).toEqual({ type: 'string', format: 'binary' });
    expect(operation.responses['200'].headers).toMatchObject({
      'Cache-Control': { schema: { type: 'string', example: 'no-store' } },
      'Content-Disposition': {
        schema: { type: 'string', example: 'attachment; filename="dontskb-export-2026-09-07.zip"' },
      },
    });
    for (const status of ['400', '404', '413']) {
      expect(operation.responses[status].content['application/problem+json'].schema).toEqual({
        $ref: '#/components/schemas/ExportProblemDetailsDto',
      });
    }
    expect(openapi.security).toEqual([{ bearer: [] }]);
  });
});
