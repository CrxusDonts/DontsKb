import { describe, expect, it } from 'vitest';

import duplicateBlockIdsFixture from '../fixtures/content-v1/duplicate-block-ids.json';
import version1Fixture from '../fixtures/content-v1/representative.json';
import version2CalloutFixture from '../fixtures/content-v2/callout-highlight.json';
import { parseEditorDocument } from '../../src/content-schema';
import {
  CURRENT_CONTENT_SCHEMA_VERSION,
  migrateEditorDocument,
  parseVersionedDocument,
} from '../../src/content-version';

describe('versioned editor content', () => {
  it('canonicalizes current content without accepting invalid current snapshots', () => {
    const upgraded = migrateEditorDocument(version2CalloutFixture, CURRENT_CONTENT_SCHEMA_VERSION);
    expect(upgraded.content).toEqual(parseEditorDocument(version2CalloutFixture));
    expect(upgraded.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
    expect(() => migrateEditorDocument(duplicateBlockIdsFixture, CURRENT_CONTENT_SCHEMA_VERSION)).toThrow(
      /duplicate blockId/,
    );
  });

  it('keeps legacy assets, internal links and nested lists canonical', () => {
    expect(parseVersionedDocument(version1Fixture, 1)).toEqual(version1Fixture);
  });

  it('accepts the current callout and highlight shape', () => {
    expect(parseEditorDocument(version2CalloutFixture)).toEqual(version2CalloutFixture);
  });

  it('rejects duplicate identities in nested content', () => {
    expect(() => parseVersionedDocument(duplicateBlockIdsFixture, 1)).toThrow(/duplicate blockId/);
  });

  it('validates against the declared version before explicitly migrating version 1 to the current version', () => {
    const upgraded = migrateEditorDocument(version1Fixture, 1);

    expect(upgraded.content).toEqual(version1Fixture);
    expect(upgraded.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
    expect(CURRENT_CONTENT_SCHEMA_VERSION).toBe(10);
    expect(() => parseVersionedDocument(version2CalloutFixture, 1)).toThrow(/unknown node type.*callout/);
  });

  it('rejects unsupported future versions before interpreting their content', () => {
    expect(() => parseVersionedDocument(version1Fixture, 999)).toThrow(/Unsupported.*999/);
    expect(() => migrateEditorDocument(version1Fixture, 999)).toThrow(/Unsupported.*999/);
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
    expect(() => parseVersionedDocument(content, 2)).toThrow(/Invalid editor document/);
  });
});
