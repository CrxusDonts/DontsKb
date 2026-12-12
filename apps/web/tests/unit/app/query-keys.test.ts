import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { invalidateDocumentMutationQueries, queryKeys, workspaceContentQueryRoots } from '../../../src/app/query-keys';

describe('queryKeys', () => {
  it('keeps detail keys under their invalidation roots', () => {
    expect(queryKeys.documents.detail('doc-1').slice(0, 1)).toEqual(queryKeys.documents.root);
    expect(queryKeys.documents.allDocsList('ws-1').slice(0, 1)).toEqual(queryKeys.documents.root);
    expect(queryKeys.documents.allDocsTag('tag-1', 'ws-1').slice(0, 1)).toEqual(queryKeys.documents.root);
    expect(queryKeys.documents.backlinks('doc-1').slice(0, 1)).toEqual(queryKeys.documents.backlinksRoot);
    expect(queryKeys.documents.tags('doc-1').slice(0, 1)).toEqual(queryKeys.documents.tagsRoot);
    expect(queryKeys.navigation.workspace('workspace-1').slice(0, 1)).toEqual(queryKeys.navigation.root);
    expect(queryKeys.captures.list({ view: 'pinned', tag: ' ai ', q: ' test ' }).slice(0, 2)).toEqual(
      queryKeys.captures.listRoot,
    );
    expect(queryKeys.captures.recent(3).slice(0, 2)).toEqual(queryKeys.captures.recentRoot);
    expect(queryKeys.captures.recentRoot).not.toEqual(queryKeys.captures.listRoot);
    expect(queryKeys.captures.recentRoot.slice(0, 1)).toEqual(queryKeys.captures.root);
    expect(queryKeys.captures.listRoot.slice(0, 1)).toEqual(queryKeys.captures.root);
    expect(queryKeys.captures.detail('cap-1').slice(0, 1)).toEqual(queryKeys.captures.root);
    expect(queryKeys.captures.tags.slice(0, 1)).toEqual(queryKeys.captures.root);
    expect(queryKeys.captures.stats.slice(0, 1)).toEqual(queryKeys.captures.root);
    expect(queryKeys.captures.undo.slice(0, 1)).toEqual(queryKeys.captures.root);
    expect(queryKeys.personalAgent.conversations('https://api.test', 'owner').slice(0, 1)).toEqual(
      queryKeys.personalAgent.root,
    );
    expect(queryKeys.personalAgent.modelCatalog('https://api.test', 'owner').slice(0, 1)).toEqual(
      queryKeys.personalAgent.root,
    );
    expect(queryKeys.personalAgent.conversationModel('https://api.test', 'owner', 'conv-1').slice(0, 1)).toEqual(
      queryKeys.personalAgent.root,
    );
  });

  it('includes every document-derived cache in the Agent invalidation set', () => {
    expect(workspaceContentQueryRoots).toEqual(
      new Set([
        'document',
        'document-tree',
        'document-navigation',
        'document-search',
        'document-trash',
        'document-versions',
        'workspace-tags',
        'document-tags',
        'document-backlinks',
      ]),
    );
  });

  it('preserves import throwOnError semantics and restore settle semantics in document invalidation helper', async () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockRejectedValueOnce(new Error('network down'));

    await expect(invalidateDocumentMutationQueries(queryClient, 'import', { throwOnError: true })).rejects.toThrow(
      'network down',
    );
    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.documents.tree }, { throwOnError: true });

    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.documents.allDocsRoot }, { throwOnError: true });
    spy.mockClear();
    spy.mockRejectedValueOnce(new Error('transient'));
    await expect(invalidateDocumentMutationQueries(queryClient, 'restore', { settle: true })).resolves.toHaveLength(8);
    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.documents.tree });
    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.documents.trash });
  });
});
