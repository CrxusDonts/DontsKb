import { createHash } from 'node:crypto';
import { extractPlainText, parseEditorDocument, type EditorBlock } from '@dontskb/editor';
import { AgentToolFailure } from './agent-tool-failure';
import type { AgentContentSource } from './agent-content-view';

export function createBlockCitation(source: AgentContentSource, blockId: string, quote: string, revision: number) {
  if (revision !== source.revision) throw new AgentToolFailure('revision_conflict');
  let block: EditorBlock | undefined;
  const visit = (node: EditorBlock) => {
    if (node.attrs?.blockId === blockId) block = node;
    for (const child of node.content ?? []) visit(child);
  };
  visit(parseEditorDocument(source.content));
  if (!block) throw new AgentToolFailure('not_found');
  const text = extractPlainText({ type: 'doc', content: [block] });
  if (!quote.trim() || quote.length > 600 || !text.includes(quote)) throw new AgentToolFailure('invalid_arguments');
  const citationId = createHash('sha256')
    .update(JSON.stringify([source.documentId, revision, blockId, quote]))
    .digest('hex')
    .slice(0, 24);
  return {
    citationId,
    documentId: source.documentId,
    title: source.title ?? '无标题',
    blockId,
    revision,
    excerpt: quote,
    url: `/documents/${encodeURIComponent(source.documentId)}?block=${encodeURIComponent(blockId)}`,
  };
}
