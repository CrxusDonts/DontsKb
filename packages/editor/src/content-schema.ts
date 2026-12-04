import { projectNodeText } from './content-definitions';
import { parseVersionedDocument } from './content-validation';
import { CURRENT_CONTENT_SCHEMA_VERSION } from './content-schema-version';

export type EditorBlock = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: EditorBlock[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
};

export type EditorDocument = EditorBlock & { type: 'doc' };

export function createEmptyDocument(blockId: string): EditorDocument {
  return parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId } }],
  });
}

export function parseEditorDocument(value: unknown): EditorDocument {
  return parseVersionedDocument(value, CURRENT_CONTENT_SCHEMA_VERSION);
}

export function extractPlainText(document: EditorDocument): string {
  return (document.content ?? []).map(node => projectNodeText(node, 'document')).join('\n');
}
