/** Explicit jumps to the same block must reach the editor again even when the URL is unchanged. */
export function documentNavigationTarget(documentId: string, blockId?: string) {
  return {
    to: '/documents/$documentId' as const,
    params: { documentId },
    search: blockId === undefined ? {} : { block: blockId },
    state: blockId === undefined ? {} : { blockNavigationToken: crypto.randomUUID() },
    resetScroll: blockId === undefined,
  };
}
