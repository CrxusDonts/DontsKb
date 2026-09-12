import { createHash } from 'node:crypto';
import type { AgentContext } from '../domain/agent-state';
import {
  readContentView,
  type ContentSnapshot,
  type ContentViewOptions,
  type ContentViewResult,
} from '../../knowledge/application/content-view';

/** Shared bounded reading re-exported over the knowledge content view capability. */
export type ContentReadOptions = ContentViewOptions;
export type AgentContentSource = ContentSnapshot;
export function readAgentContent(source: AgentContentSource, options: ContentReadOptions = {}): ContentViewResult {
  return readContentView(source, options);
}

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
}
export function contextId(context: AgentContext) {
  return `context-${hash(context)}`;
}
export function readAgentContext(context: AgentContext, options: ContentReadOptions = {}) {
  const id = contextId(context);
  const content = context.content ?? {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: id },
        content: context.text ? [{ type: 'text', text: context.text }] : [],
      },
    ],
  };
  return {
    ...readAgentContent({ documentId: id, revision: context.baseRevision ?? 0, content }, options),
    contextId: id,
    documentId: context.documentId ?? null,
    source: 'attached',
    parseStatus: context.parseStatus,
  };
}
export function projectAgentContexts(contexts: AgentContext[]) {
  const contextCharacters = 18_000;
  let remaining = contextCharacters;
  return contexts.map(context => {
    const id = contextId(context);
    if (context.proposalId)
      return {
        contextId: id,
        proposalId: context.proposalId,
        source: 'unapplied-proposal',
        text: '',
        truncated: true,
        nextCursor: undefined,
        kind: context.kind,
        title: context.title,
        documentId: context.documentId,
        baseRevision: context.baseRevision,
        nextAction:
          'Read this immutable snapshot with read_proposal using proposalId. Follow its nextCursor for long documents.',
      };
    const page = readAgentContext(context);
    const pageText = page.text ?? '';
    let end = Math.min(pageText.length, remaining);
    if (end < pageText.length && /[\uD800-\uDBFF]/.test(pageText.charAt(end - 1))) end--;
    const visible = pageText.slice(0, end);
    remaining -= visible.length;
    const truncated =
      visible.length < ('totalCharacters' in page ? (page.totalCharacters ?? pageText.length) : pageText.length);
    return {
      contextId: id,
      kind: context.kind,
      title: context.title,
      documentId: context.documentId,
      baseRevision: context.baseRevision,
      assetId: context.assetId,
      parseStatus: context.parseStatus,
      blockIds: context.blockIds?.slice(0, 32),
      blockIdsTruncated: (context.blockIds?.length ?? 0) > 32,
      format: 'markdown',
      text: visible,
      truncated,
      ...(truncated
        ? {
            ...(visible.length === pageText.length && page.nextCursor ? { nextCursor: page.nextCursor } : {}),
            nextAction:
              'Use read_attached_context with this contextId and nextCursor when provided, otherwise read from the beginning. Follow returned cursors until null.',
          }
        : {}),
    };
  });
}
