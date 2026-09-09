import { createHash } from 'node:crypto';
import { extractPlainText, parseEditorDocument, toMarkdown, type EditorBlock } from '@dontskb/editor';
import type { AgentContext } from '../domain/agent-state';
import { AgentToolFailure } from './agent-tool-failure';

const pageCharacters = 12_000;
const contextCharacters = 18_000;
export type ContentReadOptions = { view?: string | undefined; blockId?: string | undefined; cursor?: string | undefined };
export type AgentContentSource = { documentId: string; revision: number; title?: string; content: unknown };
function hash(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24); }
function entries(content: unknown) {
 const rows: { blockId: string; parentBlockId: string | null; block: EditorBlock }[] = [];
 const visit = (node: EditorBlock, parentBlockId: string | null) => {
  const id = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : null;
  if (id) rows.push({ blockId: id, parentBlockId, block: node });
  for (const child of node.content ?? []) visit(child, id ?? parentBlockId);
 };
 visit(parseEditorDocument(content), null);
 return rows;
}
function ownText(block: EditorBlock) {
 // Child blocks get their own rows. Inline marks and links still contribute their text.
 return extractPlainText({ type: 'doc', content: [{ ...block, content: (block.content ?? []).filter(node => !node.attrs?.blockId) }] });
}
export function readAgentContent(source: AgentContentSource, options: ContentReadOptions = {}) {
 const view = options.view ?? 'markdown';
 if (!['markdown', 'outline', 'blocks'].includes(view)) throw new AgentToolFailure('invalid_arguments');
 const all = entries(source.content);
 const selected = options.blockId ? all.find(item => item.blockId === options.blockId) : undefined;
 if (options.blockId && !selected) throw new AgentToolFailure('not_found');
 const rows = selected ? entries({ type: 'doc', content: [selected.block] }) : all;
 const binding = hash({ source, view, blockId: options.blockId });
 let offset = 0;
 if (options.cursor) {
  try {
   if (options.cursor.length > 512) throw new Error();
   const parsed = JSON.parse(Buffer.from(options.cursor, 'base64url').toString('utf8'));
   if (parsed.binding !== binding) throw new AgentToolFailure('revision_conflict');
   if (!Number.isSafeInteger(parsed.offset) || parsed.offset < 0) throw new Error();
   offset = parsed.offset;
  } catch (error) { if (error instanceof AgentToolFailure) throw error; throw new AgentToolFailure('invalid_arguments'); }
 }
 const next = (position: number) => Buffer.from(JSON.stringify({ binding, offset: position })).toString('base64url');
 const base = { documentId: source.documentId, revision: source.revision, title: source.title, view, totalBlocks: rows.length };
 if (view === 'blocks') {
  // Return complete subtree objects. Never split JSON or silently discard nested content.
  const roots = rows.filter(row => row.parentBlockId === null);
  if (offset > roots.length) throw new AgentToolFailure('invalid_arguments');
  const items: typeof roots = []; let size = 0; let position = offset;
  while (position < roots.length) {
   const item = roots[position]!; const length = JSON.stringify(item).length;
   if (length > pageCharacters && !items.length) throw new AgentToolFailure('result_too_large');
   if (size + length > pageCharacters) break;
   items.push(item); size += length; position++;
  }
  return { ...base, items, text: '', nextCursor: position < roots.length ? next(position) : null };
 }
 const text = view === 'markdown' ? toMarkdown(parseEditorDocument(selected ? { type: 'doc', content: [selected.block] } : source.content), { assetHref: id => `/assets/${encodeURIComponent(id)}`, documentHref: (id, block) => `/documents/${encodeURIComponent(id)}${block ? `#block-${encodeURIComponent(block)}` : ''}` }).markdown : rows.map(row => {
  const preview = ownText(row.block);
  const media = ['assetId', 'sourceAssetId', 'previewAssetId'].flatMap(key => typeof row.block.attrs?.[key] === 'string' ? [`${key}=${row.block.attrs[key]}`] : []);
  return `[${row.blockId} ${row.block.type}${row.parentBlockId ? ` parent=${row.parentBlockId}` : ''}] ${preview.slice(0, 100)}${media.length ? ` (${media.join(', ')})` : ''}\n`;
 }).join('');
 if (offset > text.length) throw new AgentToolFailure('invalid_arguments');
 let end = Math.min(offset + pageCharacters, text.length);
 if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
 return { ...base, text: text.slice(offset, end), nextCursor: end < text.length ? next(end) : null, totalCharacters: text.length };
}
export function contextId(context: AgentContext) { return `context-${hash(context)}`; }
export function readAgentContext(context: AgentContext, options: ContentReadOptions = {}) {
 const id = contextId(context);
 const content = context.content ?? { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: id }, content: context.text ? [{ type: 'text', text: context.text }] : [] }] };
 return { ...readAgentContent({ documentId: id, revision: context.baseRevision ?? 0, content }, options), contextId: id, documentId: context.documentId ?? null, source: 'attached', parseStatus: context.parseStatus };
}
export function projectAgentContexts(contexts: AgentContext[]) {
 let remaining = contextCharacters;
 return contexts.map(context => {
  const id = contextId(context);
  if (context.proposalId) return { contextId:id, proposalId:context.proposalId, source:'unapplied-proposal', text:'', truncated:true, nextCursor:undefined, kind:context.kind, title:context.title, documentId:context.documentId, baseRevision:context.baseRevision, nextAction:'Read this immutable snapshot with read_proposal using proposalId. Follow its nextCursor for long documents.' };
  const page = readAgentContext(context);
  let end = Math.min(page.text.length, remaining);
  if (end < page.text.length && /[\uD800-\uDBFF]/.test(page.text.charAt(end - 1))) end--;
  const visible = page.text.slice(0, end); remaining -= visible.length;
  const truncated = visible.length < ('totalCharacters' in page ? page.totalCharacters : page.text.length);
  return { contextId: id, kind: context.kind, title: context.title, documentId: context.documentId, baseRevision: context.baseRevision, assetId: context.assetId, parseStatus: context.parseStatus, blockIds: context.blockIds?.slice(0, 32), blockIdsTruncated: (context.blockIds?.length ?? 0) > 32, format: 'markdown', text: visible, truncated,
   ...(truncated ? { ...(visible.length === page.text.length && page.nextCursor ? { nextCursor: page.nextCursor } : {}), nextAction: 'Use read_attached_context with this contextId and nextCursor when provided, otherwise read from the beginning. Follow returned cursors until null.' } : {}) };
 });
}
