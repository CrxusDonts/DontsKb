import type { ChangeResult, PreparedChange } from '@dontskb/sdk';

import { CliError } from './errors.js';

export function captureWebUrl(baseUrl: string, captureId: string): string {
  let base: URL;
  try {
    base = new URL(baseUrl);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash)
      throw new Error();
  } catch {
    throw new CliError('usage', 'Invalid capture server URL.');
  }
  if (!captureId || captureId === '.' || captureId === '..') throw new CliError('usage', 'Invalid capture id.');
  return new URL(`/captures/${encodeURIComponent(captureId)}`, base.origin).href;
}

const AFFECTED_BLOCK_LIMIT = 12;

export function documentWebUrl(baseUrl: string, documentId: string): string {
  return new URL(`/documents/${encodeURIComponent(documentId)}`, baseUrl).href;
}

export function preparedSummary(prepared: PreparedChange, outputFile?: string): Record<string, unknown> {
  return {
    documentId: prepared.documentId,
    baseRevision: prepared.request.baseRevision,
    operationCount: prepared.request.operations.length,
    digest: prepared.digest,
    journalId: prepared.request.idempotencyKey,
    ...(outputFile === undefined ? {} : { outputFile }),
    webUrl: documentWebUrl(prepared.baseUrl, prepared.documentId),
  };
}

type ContentNode = {
  type?: unknown;
  text?: unknown;
  attrs?: unknown;
  content?: unknown;
};

function blockDetails(content: unknown): Map<string, { type?: string; text?: string }> {
  const details = new Map<string, { type?: string; text?: string }>();
  const visit = (value: unknown): string => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
    const node = value as ContentNode;
    const children = Array.isArray(node.content) ? node.content : [];
    const text = typeof node.text === 'string' ? node.text : children.map(visit).join('');
    const attrs = node.attrs && typeof node.attrs === 'object' && !Array.isArray(node.attrs) ? node.attrs : undefined;
    const blockId =
      attrs && typeof (attrs as Record<string, unknown>).blockId === 'string'
        ? ((attrs as Record<string, unknown>).blockId as string)
        : undefined;
    if (blockId) {
      details.set(blockId, {
        ...(typeof node.type === 'string' ? { type: node.type } : {}),
        ...(text ? { text: text.length > 120 ? `${text.slice(0, 117)}...` : text } : {}),
      });
    }
    return text;
  };
  visit(content);
  return details;
}

function changeDetails(result: ChangeResult): {
  changeCounts: Record<string, number>;
  affectedBlocks: Array<Record<string, unknown>>;
  omittedAffectedBlocks?: number;
} {
  const blocks = result.summary?.blocks ?? result.changedBlockIds.map(blockId => ({ blockId, changes: [] }));
  const counts: Record<string, number> = {};
  for (const block of blocks) {
    for (const change of block.changes) counts[change] = (counts[change] ?? 0) + 1;
  }
  const byId = blockDetails(result.document.content);
  const affected = blocks.map(block => ({
    blockId: block.blockId,
    changes: block.changes,
    ...byId.get(block.blockId),
  }));
  return {
    changeCounts: counts,
    affectedBlocks: affected.slice(0, AFFECTED_BLOCK_LIMIT),
    ...(affected.length > AFFECTED_BLOCK_LIMIT
      ? { omittedAffectedBlocks: affected.length - AFFECTED_BLOCK_LIMIT }
      : {}),
  };
}

export function previewSummary(prepared: PreparedChange, result: ChangeResult): Record<string, unknown> {
  return {
    documentId: result.document.id,
    title: result.document.title,
    baseRevision: prepared.request.baseRevision,
    resultingRevision: result.document.revision,
    operationCount: prepared.request.operations.length,
    changedBlockCount: result.changedBlockIds.length,
    titleChanged: result.summary?.titleChanged ?? false,
    ...changeDetails(result),
    preview: result.preview,
    replayed: result.replayed,
    webUrl: documentWebUrl(prepared.baseUrl, result.document.id),
  };
}

export function commitSummary(prepared: PreparedChange, result: ChangeResult): Record<string, unknown> {
  return {
    documentId: result.document.id,
    title: result.document.title,
    revision: result.document.revision,
    changedBlockCount: result.changedBlockIds.length,
    titleChanged: result.summary?.titleChanged ?? false,
    ...changeDetails(result),
    replayed: result.replayed,
    journalId: prepared.request.idempotencyKey,
    webUrl: documentWebUrl(prepared.baseUrl, result.document.id),
  };
}

export function previewText(prepared: PreparedChange, result: ChangeResult): string {
  const details = changeDetails(result);
  const counts = Object.entries(details.changeCounts)
    .map(([change, count]) => `${change}: ${count}`)
    .join(', ');
  const changed = result.changedBlockIds.length;
  return `Preview "${result.document.title}": revision ${prepared.request.baseRevision} → ${result.document.revision}; ${changed} block${changed === 1 ? '' : 's'} changed${counts ? `; ${counts}` : ''}. Nothing was written.`;
}
