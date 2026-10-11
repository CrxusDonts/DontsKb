import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../../src/modules/knowledge/domain/document';
import {
  createDocumentInputSchema,
  updateDocumentInputSchema,
} from '../../../../../../src/modules/knowledge/interfaces/http/document.dto';

const version2Callout = {
  type: 'doc',
  content: [
    {
      type: 'callout',
      attrs: { blockId: 'callout-v2', kind: 'tip' },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'callout-paragraph-v2' },
          content: [{ type: 'text', text: 'Current', marks: [{ type: 'highlight' }] }],
        },
      ],
    },
  ],
};

describe('document content version boundary', () => {
  it('validates declared version 1 content before migrating the write to the current version', () => {
    const content = createEmptyDocument('legacy-input');

    expect(createDocumentInputSchema.parse({ title: 'Legacy import', content, contentSchemaVersion: 1 })).toEqual({
      title: 'Legacy import',
      content,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    });
  });

  it('treats an absent incoming version as the current version', () => {
    expect(updateDocumentInputSchema.parse({ baseRevision: 1, content: version2Callout })).toEqual({
      baseRevision: 1,
      content: version2Callout,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    });
  });

  it('rejects content that is invalid for its declared or unsupported future version', () => {
    expect(() =>
      createDocumentInputSchema.parse({
        title: 'Mislabeled',
        content: version2Callout,
        contentSchemaVersion: 1,
      }),
    ).toThrow(/unknown node type.*callout/);
    expect(() =>
      createDocumentInputSchema.parse({
        title: 'Future',
        content: createEmptyDocument('future-input'),
        contentSchemaVersion: 999,
      }),
    ).toThrow(/Unsupported.*999/);
  });

  it('accepts version 4 colors at the HTTP write boundary and rejects mislabeled older content', () => {
    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'colored' },
          content: [{ type: 'text', text: 'Color', marks: [{ type: 'textColor', attrs: { color: '#245ea8' } }] }],
        },
      ],
    };
    expect(createDocumentInputSchema.parse({ title: 'Color', content, contentSchemaVersion: 4 })).toMatchObject({
      content,
    });
    expect(() => createDocumentInputSchema.parse({ title: 'Color', content, contentSchemaVersion: 3 })).toThrow();
  });

  it('accepts explicit current writes and migrates legacy version 5 without altering blocks', () => {
    const content = createEmptyDocument('v6-http');
    expect(
      createDocumentInputSchema.parse({
        title: 'Current',
        content,
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      }),
    ).toMatchObject({
      content,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    });
    expect(createDocumentInputSchema.parse({ title: 'Legacy', content, contentSchemaVersion: 5 })).toMatchObject({
      content,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    });
  });

  it('retains whole-block height at both HTTP write boundaries only for format 10', () => {
    const content = {
      type: 'doc',
      content: [{ type: 'codeBlock', attrs: { blockId: 'code', language: 'typescript', blockHeight: 640 } }],
    };
    expect(createDocumentInputSchema.parse({ title: 'Sized block', content, contentSchemaVersion: 10 })).toMatchObject({
      content,
      contentSchemaVersion: 10,
    });
    expect(updateDocumentInputSchema.parse({ baseRevision: 1, content, contentSchemaVersion: 10 })).toMatchObject({
      content,
      contentSchemaVersion: 10,
    });
    expect(() => createDocumentInputSchema.parse({ title: 'Wrong version', content, contentSchemaVersion: 9 })).toThrow(
      /unknown attribute.*blockHeight/,
    );
    expect(() => updateDocumentInputSchema.parse({ baseRevision: 1, content, contentSchemaVersion: 9 })).toThrow(
      /unknown attribute.*blockHeight/,
    );
  });

  it('preserves stored version 1 on title-only mutations and advances content writes to the current version', () => {
    const legacy = Document.hydrate({
      id: 'document-1' as never,
      workspaceId: 'workspace-1' as never,
      title: 'Legacy',
      parentId: null,
      sortOrder: 'a0',
      manualSortOrder: false,
      content: createEmptyDocument('legacy-block'),
      contentSchemaVersion: 1,
      revision: 1,
      status: 'active',
      trashedAt: null,
      trashBatchId: null,
      createdAt: new Date('2026-09-05T00:00:00.000Z'),
      updatedAt: new Date('2026-09-05T00:00:00.000Z'),
    });

    legacy.update({ title: 'Renamed', baseRevision: 1, now: new Date('2026-09-05T00:01:00.000Z') });
    expect(legacy.snapshot().contentSchemaVersion).toBe(1);

    legacy.update({
      content: createEmptyDocument('current-block'),
      baseRevision: 2,
      now: new Date('2026-09-05T00:02:00.000Z'),
    });
    expect(legacy.snapshot().contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
  });
});
