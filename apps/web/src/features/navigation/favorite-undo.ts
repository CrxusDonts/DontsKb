import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../app/query-keys';
import { authSession } from '../auth/auth-client';
import type { DocumentNavigation, NavigationApi } from './use-document-navigation';

export const favoriteUndoQueryKey = ['favorite-undo'] as const;
export interface FavoriteUndo {
  token: string;
  documentId: string;
  workspaceId: string;
  expiresAt: number;
  isCurrent: () => boolean;
  restore: () => Promise<void>;
  restoring?: boolean;
  error?: string | undefined;
}
interface FavoriteOperationState {
  version: number;
  tail: Promise<unknown>;
}
const operations = new WeakMap<QueryClient, Map<string, FavoriteOperationState>>();

export function dismissFavoriteUndo(client: QueryClient, token: string): void {
  // Never recreate a query removed by logout or dismiss a newer receipt.
  if (client.getQueryData<FavoriteUndo | null>(favoriteUndoQueryKey)?.token === token)
    client.setQueryData(favoriteUndoQueryKey, null);
}

/** PUT is an absolute favorite intent. Serialize local requests so an older
 * undo cannot arrive after a subsequent favorite intent and win on the server. */
export async function changeFavorite(
  client: QueryClient,
  api: NavigationApi,
  workspaceId: string,
  documentId: string,
  favorite: boolean,
): Promise<void> {
  const sessionIsCurrent = authSession.createSessionGuard();
  const queryKey = queryKeys.navigation.workspace(workspaceId);
  const navigationQuery = client.getQueryCache().find({ queryKey, exact: true });
  let byDocument = operations.get(client);
  if (!byDocument) operations.set(client, (byDocument = new Map()));
  const scope = JSON.stringify([workspaceId, documentId]);
  let state = byDocument.get(scope);
  if (!state) byDocument.set(scope, (state = { version: 0, tail: Promise.resolve() }));
  const operation = state;
  const version = ++operation.version;
  const sameScope = () =>
    sessionIsCurrent() &&
    navigationQuery !== undefined &&
    client.getQueryCache().find({ queryKey, exact: true }) === navigationQuery;
  const isCurrent = () => sameScope() && operation.version === version;
  const previous = client.getQueryData<FavoriteUndo | null>(favoriteUndoQueryKey);
  if (previous?.documentId === documentId && previous.workspaceId === workspaceId)
    dismissFavoriteUndo(client, previous.token);
  const request = operation.tail
    .catch(() => undefined)
    .then(async () => {
      if (!isCurrent()) return;
      await api.favorite(documentId, favorite);
      if (!sameScope()) return;
      if (!isCurrent()) {
        // A dispatched old intent may have changed the server even if a newer
        // request later fails. Reconcile that result without offering stale undo.
        void client.invalidateQueries({ queryKey: queryKeys.navigation.root }).catch(() => undefined);
        return;
      }
      // Only reflect confirmed removal. Restores use a fresh server list rather
      // than appending a cached title or reconstructing a later favorite state.
      if (!favorite) {
        client.setQueryData<DocumentNavigation>(queryKey, current =>
          current
            ? { ...current, favorites: current.favorites.filter(item => item.documentId !== documentId) }
            : current,
        );
        client.setQueryDefaults(favoriteUndoQueryKey, { gcTime: Infinity });
        const receipt: FavoriteUndo = {
          token: crypto.randomUUID(),
          documentId,
          workspaceId,
          expiresAt: Date.now() + 7000,
          isCurrent,
          restore: () => {
            const restoring = operation.tail
              .catch(() => undefined)
              .then(async () => {
                if (!isCurrent()) return;
                await api.favorite(documentId, true);
              });
            operation.tail = restoring;
            return restoring;
          },
        };
        client.setQueryData(favoriteUndoQueryKey, receipt);
      }
      // A refresh failure does not undo the acknowledged favorite mutation.
      void client.invalidateQueries({ queryKey: queryKeys.navigation.root }).catch(() => undefined);
    });
  operation.tail = request;
  await request;
}
