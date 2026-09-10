import {
 BLOCK_ID_NODE_TYPES, contentNodeShapeSchema, extractPlainText, fromMarkdown, getContentCapabilities,
 repairMissingBlockIds, validateContentAttributes, validateContentNode,
 type ContentOperation, type ContentValidationIssue, type EditorBlock, type EditorDocument,
} from '@dontskb/editor';
import { z } from 'zod';
import { AgentToolFailure, parseToolArguments, projectContentIssues, type AgentToolFailureCode, type AgentToolFailureDetail } from './agent-tool-failure';

/**
 * Model-facing content protocol. The model states writing intent and names stable targets; this module owns
 * node identity, fragment conversion and edit-level errors. It is a pure function over a document snapshot and
 * emits only operations the existing atomic write port already understands.
 */
export const AGENT_CONTENT_EDIT_TYPES = ['insert', 'replace', 'replace_text', 'delete', 'move', 'set_attributes', 'set_image', 'set_diagram'] as const;
const identifier = z.string().min(1).max(256);

export const agentContentEditShape = z.object({
 type: z.enum(AGENT_CONTENT_EDIT_TYPES),
 markdown: z.string().min(1).max(60_000).optional(),
 blocks: z.array(contentNodeShapeSchema).min(1).max(50).optional(),
 blockId: identifier.optional(),
 blockIds: z.array(identifier).min(1).max(50).optional(),
 find: z.string().min(1).max(2_000).optional(),
 replace: z.string().max(2_000).optional(),
 replaceAll: z.boolean().optional(),
 afterBlockId: identifier.optional(),
 beforeBlockId: identifier.optional(),
 parentBlockId: identifier.optional(),
 at: z.enum(['start', 'end']).optional(),
 attributes: z.record(z.string(), z.unknown()).optional(),
 assetId: z.uuid().optional(),
 sourceAssetId: z.uuid().optional(),
 previewAssetId: z.uuid().optional(),
}).strict();

export const agentContentEditSchema = agentContentEditShape.superRefine((edit, context) => {
 const reject = (message: string) => context.addIssue({ code: 'custom', message, path: [] });
 const anchors = (edit.afterBlockId !== undefined ? 1 : 0) + (edit.beforeBlockId !== undefined ? 1 : 0)
  + (edit.parentBlockId !== undefined || edit.at !== undefined ? 1 : 0);
 const fragments = (edit.markdown !== undefined ? 1 : 0) + (edit.blocks !== undefined ? 1 : 0);
 switch (edit.type) {
  case 'insert':
   if (anchors !== 1) return reject('Provide exactly one anchor: afterBlockId, beforeBlockId, or parentBlockId with optional at.');
   if (fragments !== 1) return reject('Provide exactly one of markdown or blocks.');
   return;
  case 'move':
   if (anchors !== 1) return reject('Provide exactly one anchor: afterBlockId, beforeBlockId, or parentBlockId with optional at.');
   if (edit.blockIds === undefined) return reject('move requires blockIds.');
   return;
  case 'replace':
   if (edit.blockId === undefined) return reject('replace requires blockId.');
   if (fragments !== 1) return reject('Provide exactly one of markdown or blocks.');
   return;
  case 'replace_text':
   if (edit.blockId === undefined || edit.find === undefined || edit.replace === undefined) return reject('replace_text requires blockId, find and replace.');
   return;
  case 'delete':
   if (edit.blockIds === undefined) return reject('delete requires blockIds.');
   return;
  case 'set_attributes':
   if (edit.blockId === undefined || edit.attributes === undefined) return reject('set_attributes requires blockId and attributes.');
   return;
  case 'set_image':
   if (edit.blockId === undefined || edit.assetId === undefined) return reject('set_image requires blockId and assetId.');
   return;
  case 'set_diagram':
   if (edit.blockId === undefined || edit.sourceAssetId === undefined || edit.previewAssetId === undefined) return reject('set_diagram requires blockId, sourceAssetId and previewAssetId.');
   return;
 }
});
export const agentContentEditsSchema = z.array(agentContentEditSchema).max(20);
export type AgentContentEdit = z.infer<typeof agentContentEditSchema>;
export type AgentContentEditWarning = { editIndex: number; code: string; message: string };
export type AgentContentEditResult = { operations: ContentOperation[]; warnings: AgentContentEditWarning[] };

/** Published to the model verbatim; a unit test keeps these keys in step with agentContentEditShape. */
export const agentContentEditJsonSchema = {
 type: 'object',
 additionalProperties: false,
 required: ['type'],
 properties: {
  type: { type: 'string', enum: AGENT_CONTENT_EDIT_TYPES, description: 'insert=new blocks at an anchor; replace=rewrite one block; replace_text=exact string swap inside one block; delete; move; set_attributes; set_image; set_diagram.' },
  markdown: { type: 'string', description: 'Fragment for insert/replace. Covers headings, paragraphs, lists, task lists, quotes, fenced code (including mermaid), GFM tables, links and emphasis. Never write blockId. Mutually exclusive with blocks.' },
  blocks: { type: 'array', description: 'Escape hatch for structures Markdown cannot express (callout, columns, details, table attributes). Node objects with type/attrs/content; omit every blockId. Mutually exclusive with markdown.', items: { type: 'object', additionalProperties: true } },
  blockId: { type: 'string', description: 'Stable target block ID from read_document outline/blocks.' },
  blockIds: { type: 'array', description: 'Target block IDs for delete and move.', items: { type: 'string' } },
  find: { type: 'string', description: 'Exact literal text to locate for replace_text.' },
  replace: { type: 'string', description: 'Replacement text for replace_text; an empty string deletes the match.' },
  replaceAll: { type: 'boolean', description: 'Required when find matches more than once. Applies to every match inside the target block subtree.' },
  afterBlockId: { type: 'string', description: 'Anchor: place immediately after this block. One anchor form only.' },
  beforeBlockId: { type: 'string', description: 'Anchor: place immediately before this block. One anchor form only.' },
  parentBlockId: { type: 'string', description: 'Anchor: place inside this block. Omit to mean the document root. Combine with at.' },
  at: { type: 'string', enum: ['start', 'end'], description: 'Where inside the anchored parent; defaults to end.' },
  attributes: { type: 'object', description: 'Attribute patch for set_attributes, merged with the current attributes. blockId is immutable and rejected.', additionalProperties: true },
  assetId: { type: 'string', description: 'Workspace asset UUID for set_image.' },
  sourceAssetId: { type: 'string', description: 'Draw.io source asset UUID for set_diagram.' },
  previewAssetId: { type: 'string', description: 'Rendered preview asset UUID for set_diagram; must differ from sourceAssetId.' },
 },
} as const;

const addressable = new Set<string>(BLOCK_ID_NODE_TYPES);
let leafNodeTypes: ReadonlySet<string> | undefined;
function leafTypes(): ReadonlySet<string> {
 return leafNodeTypes ??= new Set(getContentCapabilities().nodes.filter(node => node.contentExpression.trim().length === 0).map(node => node.type));
}
function stableStringify(value: unknown): string {
 if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
 if (value !== null && typeof value === 'object') {
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`).join(',')}}`;
 }
 return JSON.stringify(value) ?? 'null';
}
function stripBlockIds(node: EditorBlock): EditorBlock {
 const attrs = node.attrs === undefined ? undefined : structuredClone(node.attrs);
 if (attrs !== undefined) delete attrs.blockId;
 return {
  ...node,
  ...(attrs === undefined ? {} : { attrs }),
  ...(node.content === undefined ? {} : { content: node.content.map(stripBlockIds) }),
 };
}
function excerptOf(node: EditorBlock): string {
 return extractPlainText({ type: 'doc', content: [node] }).slice(0, 300);
}

type BlockEntry = { node: EditorBlock; parent: EditorBlock | null };
type Destination = { parentBlockId: string | null; beforeBlockId: string | null };

function indexAddressableBlocks(root: EditorDocument): Map<string, BlockEntry> {
 const index = new Map<string, BlockEntry>();
 const visit = (node: EditorBlock, parent: EditorBlock | null): void => {
  const blockId = node.attrs?.blockId;
  if (addressable.has(node.type) && typeof blockId === 'string' && blockId.length > 0) index.set(blockId, { node, parent });
  for (const child of node.content ?? []) visit(child, node);
 };
 visit(root, null);
 return index;
}

export function parseContentEdits(value: unknown): AgentContentEdit[] {
 return parseToolArguments(agentContentEditsSchema, value);
}

/** Markdown or model-supplied structure to identified blocks. Identity is always assigned here, never accepted. */
export function convertContentFragment(fragment: { markdown?: string | undefined; blocks?: readonly EditorBlock[] | undefined }, editIndex = 0): { blocks: EditorBlock[]; warnings: AgentContentEditWarning[] } {
 if (fragment.markdown !== undefined) {
  const parsed = fromMarkdown(fragment.markdown);
  return { blocks: parsed.content.content ?? [], warnings: parsed.warnings.map(warning => ({ editIndex, code: warning.code, message: warning.message })) };
 }
 const blocks = repairMissingBlockIds({ type: 'doc', content: (fragment.blocks ?? []).map(stripBlockIds) }).content ?? [];
 const issues = blocks.flatMap((block, position) => validateContentNode(block)
  .map((issue): ContentValidationIssue => ({ ...issue, path: [position, ...issue.path] })));
 if (issues.length) throw new AgentToolFailure('content_invalid', { editIndex, issueCount: issues.length, issues: projectContentIssues(issues) });
 return { blocks, warnings: [] };
}

export function convertContentEdits(content: EditorDocument, edits: readonly AgentContentEdit[]): AgentContentEditResult {
 const source = structuredClone(content);
 const index = indexAddressableBlocks(source);
 const operations: ContentOperation[] = [];
 const warnings: AgentContentEditWarning[] = [];

 for (const [editIndex, edit] of edits.entries()) {
  const operationStart = operations.length;
  const failure = (code: AgentToolFailureCode, detail: AgentToolFailureDetail) => new AgentToolFailure(code, { editIndex, ...detail });
  const requireBlock = (blockId: string): BlockEntry => {
   const entry = index.get(blockId);
   if (!entry) throw failure('not_found', { blockId, reason: 'block_not_found' });
   return entry;
  };
  const blockIdOf = (entry: BlockEntry): string => String(entry.node.attrs?.blockId);
  const parentAnchor = (parent: EditorBlock | null): string | null => parent === null || parent.type === 'doc' ? null : String(parent.attrs?.blockId);
  const siblingsOf = (entry: BlockEntry): EditorBlock[] => (entry.parent ?? source).content ?? [];
  const firstAddressable = (children: EditorBlock[]): string | null => {
   const child = children.find(item => addressable.has(item.type) && typeof item.attrs?.blockId === 'string');
   return child ? String(child.attrs?.blockId) : null;
  };
  /** The block the inserted fragment must land before, skipping siblings that carry no identity. */
  const followingAnchor = (entry: BlockEntry): string | null => {
   const siblings = siblingsOf(entry);
   const rest = siblings.slice(siblings.indexOf(entry.node) + 1);
   return firstAddressable(rest);
  };
  const destinationAfter = (entry: BlockEntry): Destination => ({ parentBlockId: parentAnchor(entry.parent), beforeBlockId: followingAnchor(entry) });
  const resolveDestination = (anchored: AgentContentEdit): Destination => {
   if (anchored.afterBlockId !== undefined) return destinationAfter(requireBlock(anchored.afterBlockId));
   if (anchored.beforeBlockId !== undefined) {
    const entry = requireBlock(anchored.beforeBlockId);
    return { parentBlockId: parentAnchor(entry.parent), beforeBlockId: anchored.beforeBlockId };
   }
   if (anchored.parentBlockId !== undefined) {
    const parent = requireBlock(anchored.parentBlockId).node;
    return { parentBlockId: anchored.parentBlockId, beforeBlockId: anchored.at === 'start' ? firstAddressable(parent.content ?? []) : null };
   }
   return { parentBlockId: null, beforeBlockId: anchored.at === 'start' ? firstAddressable(source.content ?? []) : null };
  };
  const fragment = (): EditorBlock[] => {
   const converted = convertContentFragment(edit, editIndex);
   warnings.push(...converted.warnings);
   return converted.blocks;
  };
  const replaceOperations = (entry: BlockEntry, blocks: EditorBlock[]): ContentOperation[] => {
   const targetId = blockIdOf(entry);
   const produced = blocks[0];
   if (blocks.length === 1 && produced !== undefined && produced.type === entry.node.type && !leafTypes().has(entry.node.type)) {
    const producedAttributes: Record<string, unknown> = { ...produced.attrs };
    delete producedAttributes.blockId;
    const current = Object.fromEntries(Object.entries(entry.node.attrs ?? {}).filter(([key]) => key !== 'blockId'));
    // updateBlockAttributes merges, so identity is only safe to keep when the fragment restates every current key.
    if (Object.keys(current).every(key => key in producedAttributes)) {
     const preserved: ContentOperation[] = [];
     if (stableStringify(current) !== stableStringify(producedAttributes)) preserved.push({ type: 'updateBlockAttributes', blockId: targetId, attributes: producedAttributes });
     if (produced.content !== undefined) preserved.push({ type: 'replaceBlockContent', blockId: targetId, content: produced.content });
     return preserved;
    }
   }
   return [{ type: 'deleteBlocks', blockIds: [targetId] }, { type: 'insertBlocks', ...destinationAfter(entry), blocks }];
  };
  const replaceTextOperations = (): ContentOperation[] => {
   const target = requireBlock(edit.blockId!);
   const targetId = blockIdOf(target);
   const find = edit.find!;
   const replacement = edit.replace!;
   const owners: EditorBlock[] = [];
   const collect = (node: EditorBlock): void => {
    if (addressable.has(node.type) && typeof node.attrs?.blockId === 'string') owners.push(node);
    for (const child of node.content ?? []) collect(child);
   };
   collect(target.node);
   type Occurrence = { nodeIndex: number; start: number };
   const ordered: EditorBlock[] = [];
   const byOwner = new Map<EditorBlock, Occurrence[]>();
   let spanning = 0;
   for (const owner of owners) {
    const segments: { nodeIndex: number; start: number; end: number }[] = [];
    let text = '';
    (owner.content ?? []).forEach((child, nodeIndex) => {
     if (child.type !== 'text' || typeof child.text !== 'string') return;
     segments.push({ nodeIndex, start: text.length, end: text.length + child.text.length });
     text += child.text;
    });
    for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) {
     const from = segments.find(segment => at >= segment.start && at < segment.end);
     const to = segments.find(segment => at + find.length > segment.start && at + find.length <= segment.end);
     if (from === undefined || from !== to) { spanning += 1; continue; }
     if (!byOwner.has(owner)) { byOwner.set(owner, []); ordered.push(owner); }
     byOwner.get(owner)!.push({ nodeIndex: from.nodeIndex, start: at - from.start });
    }
   }
   const direct = ordered.filter(owner => owner === target.node);
   const nested = ordered.filter(owner => owner !== target.node);
   const candidates = nested.map(owner => ({ blockId: String(owner.attrs?.blockId), type: owner.type }));
   if (ordered.length === 0) {
    if (spanning === 0) throw failure('not_found', { blockId: targetId, reason: 'no_match', excerpt: excerptOf(target.node) });
    throw failure('invalid_arguments', { blockId: targetId, reason: 'spans_formatted_runs', matchCount: spanning, suggestion: 'replace', excerpt: excerptOf(target.node) });
   }
   if (direct.length === 0 && edit.replaceAll !== true) throw failure('invalid_arguments', { blockId: targetId, reason: 'nested_block', candidates, excerpt: excerptOf(target.node) });
   const matchCount = ordered.reduce((total, owner) => total + byOwner.get(owner)!.length, 0);
   if (matchCount > 1 && edit.replaceAll !== true) {
    throw failure('ambiguous_target', { blockId: targetId, matchCount, ...(candidates.length === 0 ? {} : { candidates }), excerpt: excerptOf(target.node) });
   }
   if (spanning > 0) warnings.push({ editIndex, code: 'PARTIAL_TEXT_MATCH', message: `${spanning} additional match(es) span separately formatted text runs and were left unchanged; rewrite the whole block with replace to change them.` });
   return ordered.map((owner): ContentOperation => ({
    type: 'replaceBlockContent',
    blockId: String(owner.attrs?.blockId),
    content: (owner.content ?? []).map((child, nodeIndex) => {
     const occurrences = byOwner.get(owner)!.filter(occurrence => occurrence.nodeIndex === nodeIndex);
     if (occurrences.length === 0) return child;
     const text = String(child.text ?? '');
     return {
      ...child,
      text: edit.replaceAll === true
       ? text.split(find).join(replacement)
       : [...occurrences].sort((left, right) => right.start - left.start)
        .reduce((current, occurrence) => `${current.slice(0, occurrence.start)}${replacement}${current.slice(occurrence.start + find.length)}`, text),
     };
    }).filter(child => child.type !== 'text' || child.text !== ''),
   }));
  };

  switch (edit.type) {
   case 'insert':
    operations.push({ type: 'insertBlocks', ...resolveDestination(edit), blocks: fragment() });
    break;
   case 'replace':
    operations.push(...replaceOperations(requireBlock(edit.blockId!), fragment()));
    break;
   case 'replace_text':
    operations.push(...replaceTextOperations());
    break;
   case 'delete':
    for (const blockId of edit.blockIds!) requireBlock(blockId);
    operations.push({ type: 'deleteBlocks', blockIds: edit.blockIds! });
    break;
   case 'move':
    for (const blockId of edit.blockIds!) requireBlock(blockId);
    operations.push({ type: 'moveBlocks', blockIds: edit.blockIds!, ...resolveDestination(edit) });
    break;
   case 'set_attributes': {
    const entry = requireBlock(edit.blockId!);
    const attributes = edit.attributes!;
    if ('blockId' in attributes) throw failure('invalid_arguments', { blockId: edit.blockId, reason: 'block_id_immutable' });
    const issues = validateContentAttributes(entry.node.type, { ...entry.node.attrs, ...attributes });
    if (issues.length) throw failure('content_invalid', { blockId: edit.blockId, issueCount: issues.length, issues: projectContentIssues(issues) });
    operations.push({ type: 'updateBlockAttributes', blockId: edit.blockId!, attributes });
    break;
   }
   case 'set_image':
    requireBlock(edit.blockId!);
    operations.push({ type: 'replaceImage', blockId: edit.blockId!, assetId: edit.assetId! });
    break;
   case 'set_diagram':
    requireBlock(edit.blockId!);
    operations.push({ type: 'replaceDiagram', blockId: edit.blockId!, sourceAssetId: edit.sourceAssetId!, previewAssetId: edit.previewAssetId! });
    break;
  }
  // Keep content and attributes current for subsequent edits while retaining the
  // baseline's placement anchors. Clone payloads so later edits cannot rewrite
  // earlier operations or the caller's document.
  for (const operation of operations.slice(operationStart)) {
   if (operation.type === 'replaceBlockContent') {
    requireBlock(operation.blockId).node.content = structuredClone(operation.content);
   } else if (operation.type === 'updateBlockAttributes') {
    const node = requireBlock(operation.blockId).node;
    node.attrs = { ...node.attrs, ...structuredClone(operation.attributes) };
   }
  }
 }
 return { operations, warnings };
}
