import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

class DocumentMutations {
  private readonly pending = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  isPending(documentId: string): boolean {
    return this.pending.has(documentId);
  }

  async wait(documentId: string): Promise<void> {
    while (this.pending.has(documentId)) {
      await this.pending.get(documentId);
    }
  }

  run<T>(documentId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.pending.get(documentId);
    const result = Promise.resolve().then(async () => {
      await previous;
      return operation();
    });
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    // Registration is synchronous, before any flush, request, or route change.
    this.pending.set(documentId, settled);
    this.emit();
    return result.finally(() => {
      if (this.pending.get(documentId) === settled) {
        this.pending.delete(documentId);
        this.emit();
      }
    });
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

const mutationsByClient = new WeakMap<QueryClient, DocumentMutations>();

export function documentMutations(queryClient: QueryClient): DocumentMutations {
  let mutations = mutationsByClient.get(queryClient);
  if (mutations === undefined) {
    mutations = new DocumentMutations();
    mutationsByClient.set(queryClient, mutations);
  }
  return mutations;
}

export function useDocumentMutationPending(documentId: string): boolean {
  const mutations = documentMutations(useQueryClient());
  return useSyncExternalStore(
    mutations.subscribe,
    () => mutations.isPending(documentId),
    () => mutations.isPending(documentId),
  );
}
