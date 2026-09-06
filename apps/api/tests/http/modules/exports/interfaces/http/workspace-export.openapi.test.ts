import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

describe('workspace export OpenAPI contract', () => {
  it('publishes the authenticated ZIP response and RFC9457 size failure', () => {
    const openapi = JSON.parse(readFileSync(
      new URL('../../../../../../../../packages/api-client/openapi.json', import.meta.url),
      'utf8',
    ));
    const operation = openapi.paths['/api/v1/exports/workspace']?.get;

    expect(operation.responses['200'].content['application/zip'].schema).toEqual({ type: 'string', format: 'binary' });
    expect(operation.responses['200'].headers).toMatchObject({
      'Cache-Control': { schema: { type: 'string', example: 'no-store' } },
      'Content-Disposition': { schema: { type: 'string', example: 'attachment; filename="dontskb-export-2026-09-07.zip"' } },
    });
    expect(operation.responses['413'].content['application/problem+json'].schema)
      .toEqual({ $ref: '#/components/schemas/ExportProblemDetailsDto' });
    expect(openapi.security).toEqual([{ bearer: [] }]);
  });
});
