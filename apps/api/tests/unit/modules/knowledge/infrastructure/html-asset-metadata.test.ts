import { describe, expect, it } from 'vitest';
import type { EditorDocument } from '@dontskb/editor';
import { AssetNotFoundError } from '../../../../../src/modules/assets/domain/asset';
import { ContentProtocolError } from '../../../../../src/modules/knowledge/application/content-protocol-errors';
import { validateHtmlAssetMetadata } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

const assetId = '00000000-0000-4000-8000-000000000010';
const asset = { id: assetId, filename: 'report.html', mimeType: 'text/html', size: 123 };
const content = (attrs: Record<string, unknown> = {}): EditorDocument => ({
  type: 'doc',
  content: [
    {
      type: 'blockquote',
      attrs: { blockId: 'container' },
      content: [
        {
          type: 'htmlEmbed',
          attrs: {
            blockId: 'html',
            assetId,
            filename: 'report.html',
            mimeType: 'text/html',
            size: 123,
            title: 'HTML',
            caption: null,
            height: 420,
            externalResources: true,
            ...attrs,
          },
        },
      ],
    },
  ],
});

describe('HTML asset metadata validation', () => {
  it('accepts metadata matching the active assets selected in the document workspace', () => {
    expect(() => validateHtmlAssetMetadata(content(), new Map([[assetId, asset]]))).not.toThrow();
  });

  it('rejects a missing or foreign HTML asset omitted by the workspace query', () => {
    expect(() => validateHtmlAssetMetadata(content(), new Map())).toThrow(AssetNotFoundError);
  });

  it.each([
    { filename: 'forged.html' },
    { mimeType: 'text/plain' },
    { size: 124 },
    { mimeType: 'text/plain', filename: 'notes.txt' },
  ])('rejects forged node metadata %j', attrs => {
    expect(() => validateHtmlAssetMetadata(content(attrs), new Map([[assetId, asset]]))).toThrow(ContentProtocolError);
  });

  it('rejects a non-HTML asset even when node metadata matches that asset', () => {
    const text = { ...asset, filename: 'notes.txt', mimeType: 'text/plain' };
    expect(() => validateHtmlAssetMetadata(content(text), new Map([[assetId, text]]))).toThrow(ContentProtocolError);
  });

  it('keeps attachment metadata behavior unchanged', () => {
    const document: EditorDocument = { type: 'doc', content: [{ type: 'attachment', attrs: { ...asset, assetId } }] };
    expect(() => validateHtmlAssetMetadata(document, new Map())).not.toThrow();
  });
});
