import { describe, expect, it } from 'vitest';
import { queryKeys, workspaceContentQueryRoots } from '../../../src/app/query-keys';

describe('queryKeys', () => {
  it('keeps detail keys under their invalidation roots', () => {
    expect(queryKeys.documents.detail('doc-1').slice(0, 1)).toEqual(queryKeys.documents.root);
    expect(queryKeys.documents.allDocsList('ws-1').slice(0, 1)).toEqual(queryKeys.documents.root);
    expect(queryKeys.documents.allDocsTag('tag-1', 'ws-1').slice(0, 1)).toEqual(queryKeys.documents.root);
    expect(queryKeys.documents.backlinks('doc-1').slice(0, 1)).toEqual(queryKeys.documents.backlinksRoot);
    expect(queryKeys.documents.tags('doc-1').slice(0, 1)).toEqual(queryKeys.documents.tagsRoot);
    expect(queryKeys.navigation.workspace('workspace-1').slice(0, 1)).toEqual(queryKeys.navigation.root);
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
});
