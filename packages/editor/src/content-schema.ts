import { parseVersionedDocument } from './content-version';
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
  const textOf = (node: EditorBlock): string => {
    if (node.type === 'text') {
      return node.text ?? '';
    }
    if (node.type === 'assetImage') {
      const alt = node.attrs?.alt;
      return typeof alt === 'string' && alt.length > 0 ? alt : String(node.attrs?.filename ?? '');
    }
    if (node.type === 'diagram') return String(node.attrs?.title ?? '图表');
    if (node.type === 'attachment') {
      return String(node.attrs?.filename ?? '');
    }
    return (node.content ?? []).map(textOf).join(node.type === 'tableRow' ? '\t' : ['table', 'tableCell', 'tableHeader', 'details', 'detailsContent', 'columns', 'column'].includes(node.type) ? '\n' : '');
  };

  return (document.content ?? []).map(textOf).join('\n');
}
