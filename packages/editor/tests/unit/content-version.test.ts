import { describe, expect, it } from 'vitest';

import duplicateBlockIdsFixture from '../fixtures/content-v1/duplicate-block-ids.json';
import version1Fixture from '../fixtures/content-v1/representative.json';
import version2CalloutFixture from '../fixtures/content-v2/callout-highlight.json';
import { parseEditorDocument } from '../../src/content-schema';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '../../src/content-schema-version';
import { parseVersionedDocument } from '../../src/content-validation';

describe('versioned editor content', () => {
  it('canonicalizes current content without accepting invalid current snapshots', () => {
    expect(parseVersionedDocument(version2CalloutFixture, CURRENT_CONTENT_SCHEMA_VERSION)).toEqual(
      parseEditorDocument(version2CalloutFixture),
    );
    expect(() => parseVersionedDocument(duplicateBlockIdsFixture, CURRENT_CONTENT_SCHEMA_VERSION)).toThrow(
      /duplicate blockId/,
    );
  });

  it('rejects historical versions without interpreting their content', () => {
    expect(() => parseVersionedDocument(version1Fixture, 1)).toThrow(/Unsupported.*1/);
    expect(() => parseVersionedDocument(version1Fixture, 5)).toThrow(/Unsupported.*5/);
  });

  it('accepts the current callout and highlight shape', () => {
    expect(parseEditorDocument(version2CalloutFixture)).toEqual(version2CalloutFixture);
  });

  it('rejects duplicate identities in nested content', () => {
    expect(() => parseVersionedDocument(duplicateBlockIdsFixture, CURRENT_CONTENT_SCHEMA_VERSION)).toThrow(
      /duplicate blockId/,
    );
  });

  it('rejects unsupported future versions before interpreting their content', () => {
    expect(() => parseVersionedDocument(version1Fixture, 999)).toThrow(/Unsupported.*999/);
  });

  it.each([
    [
      'unknown callout kind',
      {
        ...(version2CalloutFixture as Record<string, unknown>),
        content: [
          {
            ...(version2CalloutFixture as { content: Array<Record<string, unknown>> }).content[0],
            attrs: { blockId: 'callout-v2', kind: 'danger' },
          },
        ],
      },
    ],
    [
      'custom highlight color',
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'colored-highlight' },
            content: [
              { type: 'text', text: 'No custom colors', marks: [{ type: 'highlight', attrs: { color: '#fff' } }] },
            ],
          },
        ],
      },
    ],
  ])('rejects the non-canonical version 2 shape: %s', (_name, content) => {
    expect(() => parseVersionedDocument(content, CURRENT_CONTENT_SCHEMA_VERSION)).toThrow(/Invalid editor document/);
  });
});
