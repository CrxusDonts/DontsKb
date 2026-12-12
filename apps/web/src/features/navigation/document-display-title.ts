import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { notifyManager, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useReducer } from 'react';
import { queryKeys } from '../../app/query-keys';
import type { DocumentSnapshot } from '../documents/use-document';

export function isUnnamedDocument(title: string): boolean {
  return !title.trim() || title.trim() === '未命名页面';
}
function inlineText(block: EditorBlock): string {
  return block.text ?? (block.type === 'hardBreak' ? ' ' : (block.content ?? []).map(inlineText).join(''));
}
function firstTextBlock(block: EditorBlock): string {
  if (['paragraph', 'heading', 'codeBlock'].includes(block.type)) {
    const text = inlineText(block).replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  for (const child of block.content ?? []) {
    const text = firstTextBlock(child);
    if (text) return text;
  }
  return '';
}
/** A navigation label only. The persisted title and tree ordering stay authoritative. */
export function documentDisplayTitle(title: string, content?: EditorDocument, snippet = ''): string {
  if (!isUnnamedDocument(title)) return title;
  const preview =
    snippet
      .split(/\r?\n/u)
      .map(line => line.replace(/\s+/g, ' ').trim())
      .find(Boolean) ?? '';
  const text = (content ? firstTextBlock(content) : '') || preview;
  if (!text) return '未命名页面';
  const sentence = text.match(/^.*?(?:[。！？]|[.!?](?=\s|$))/u)?.[0] ?? text;
  const characters = Array.from(sentence);
  return characters.length > 40 ? `${characters.slice(0, 40).join('')}…` : sentence;
}
/** Subscribe to existing snapshots; this hook never creates a query or requests content. */
export function useDocumentDisplayTitle() {
  const client = useQueryClient();
  const [cacheRevision, refresh] = useReducer(value => value + 1, 0);
  useEffect(
    () =>
      client.getQueryCache().subscribe(
        notifyManager.batchCalls(event => {
          if (
            event.query.queryKey[0] === queryKeys.documents.root[0] &&
            ['updated', 'added', 'removed'].includes(event.type)
          )
            refresh();
        }),
      ),
    [client],
  );
  return useCallback(
    (id: string, title: string, snippet = '', workspaceId?: string) => {
      if (!isUnnamedDocument(title)) return title;
      const snapshot = client.getQueryData<DocumentSnapshot>(queryKeys.documents.detail(id));
      const content =
        snapshot && (workspaceId === undefined || snapshot.ownerId === workspaceId) ? snapshot.content : undefined;
      return documentDisplayTitle(title, content, snippet);
    },
    [client, cacheRevision],
  );
}
