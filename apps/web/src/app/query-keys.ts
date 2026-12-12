import type { QueryClient } from '@tanstack/react-query';

export interface CaptureListFilterKey {
  view?: string | undefined;
  kind?: string | undefined;
  tag?: string | undefined;
  q?: string | undefined;
}

export const queryKeys = {
  documents: {
    root: ['document'] as const,
    detail: (documentId: string) => ['document', documentId] as const,
    allDocsRoot: ['document', 'all-docs'] as const,
    allDocsList: (accountScope?: string) => ['document', 'all-docs', 'list', accountScope ?? 'default'] as const,
    allDocsTagsRoot: ['document', 'all-docs', 'tag'] as const,
    allDocsTag: (tagKey: string, accountScope?: string) =>
      ['document', 'all-docs', 'tag', accountScope ?? 'default', tagKey] as const,
    tree: ['document-tree'] as const,
    trash: ['document-trash'] as const,
    versionsRoot: ['document-versions'] as const,
    versions: (documentId: string) => ['document-versions', documentId] as const,
    version: (documentId: string, versionId: string | undefined) =>
      ['document-version', documentId, versionId] as const,
    backlinksRoot: ['document-backlinks'] as const,
    backlinks: (documentId: string) => ['document-backlinks', documentId] as const,
    tagsRoot: ['document-tags'] as const,
    tags: (documentId: string) => ['document-tags', documentId] as const,
    tagMutation: (documentId: string) => ['document-tags-mutation', documentId] as const,
  },
  navigation: {
    root: ['document-navigation'] as const,
    workspace: (workspaceId: string | undefined) => ['document-navigation', workspaceId] as const,
  },
  search: {
    root: ['document-search'] as const,
    page: (query: string, cursor: string | null, filters?: object) =>
      filters && Object.keys(filters).length > 0
        ? (['document-search', query, cursor, filters] as const)
        : (['document-search', query, cursor] as const),
  },
  workspaceTags: {
    root: ['workspace-tags'] as const,
    matching: (prefix: string) => ['workspace-tags', prefix] as const,
    exact: (name: string) => ['workspace-tags', 'exact', name] as const,
  },
  workspaceActivity: {
    root: ['workspace-activity'] as const,
    summary: (origin: string, accountId: string, timeZone: string, today: string, range: string) =>
      ['workspace-activity', origin, accountId, 'summary', timeZone, today, range] as const,
    day: (origin: string, accountId: string, timeZone: string, date: string, page: number) =>
      ['workspace-activity', origin, accountId, 'day', timeZone, date, page] as const,
  },
  captures: {
    root: ['captures'] as const,
    tags: ['captures', 'tags'] as const,
    stats: ['captures', 'stats'] as const,
    recentRoot: ['captures', 'recent'] as const,
    recent: (limit: number) => ['captures', 'recent', limit] as const,
    listRoot: ['captures', 'list'] as const,
    list: (filters: CaptureListFilterKey) =>
      [
        'captures',
        'list',
        {
          view: filters.view ?? 'all',
          kind: filters.kind ?? null,
          tag: filters.tag?.trim() || null,
          q: filters.q?.trim() ?? '',
        },
      ] as const,
    detail: (id: string) => ['captures', 'detail', id] as const,
    undo: ['captures', 'undo'] as const,
  },
  personalAgent: {
    root: ['personal-agent'] as const,
    scope: (origin: string, owner: string | undefined) => ['personal-agent', origin, owner] as const,
    conversations: (origin: string, owner: string | undefined) =>
      ['personal-agent', origin, owner, 'conversations'] as const,
    modelCatalog: (origin: string, owner: string | undefined) =>
      ['personal-agent', origin, owner, 'model-catalog'] as const,
    scheduleDirectory: (origin: string, owner: string | undefined) =>
      ['personal-agent', origin, owner, 'schedule-directory'] as const,
    schedules: (origin: string, owner: string | undefined, id: string | null) =>
      ['personal-agent', origin, owner, 'schedules', id] as const,
    conversationModel: (origin: string, owner: string | undefined, conversationId: string | null) =>
      ['personal-agent', origin, owner, 'conversation-model', conversationId] as const,
    approvalSettings: (origin: string, owner: string | undefined) =>
      ['personal-agent', origin, owner, 'approval-settings'] as const,
  },
  settings: ['settings'] as const,
  authDevices: ['auth-devices'] as const,
  deviceAuthorization: (userCode: string | undefined) => ['device-authorization', userCode] as const,
} as const;

const documentMutationInvalidationKeys = {
  import: [
    queryKeys.documents.tree,
    queryKeys.documents.allDocsRoot,
    queryKeys.search.root,
    queryKeys.workspaceTags.root,
    queryKeys.documents.tagsRoot,
    queryKeys.documents.backlinksRoot,
  ],
  trash: [
    queryKeys.documents.tree,
    queryKeys.navigation.root,
    queryKeys.search.root,
    queryKeys.workspaceTags.root,
    queryKeys.documents.tagsRoot,
    queryKeys.documents.backlinksRoot,
    queryKeys.documents.allDocsRoot,
    queryKeys.documents.trash,
  ],
  restore: [
    queryKeys.documents.tree,
    queryKeys.documents.trash,
    queryKeys.documents.root,
    queryKeys.navigation.root,
    queryKeys.search.root,
    queryKeys.workspaceTags.root,
    queryKeys.documents.tagsRoot,
    queryKeys.documents.backlinksRoot,
  ],
} as const;

export type DocumentMutationInvalidationKind = keyof typeof documentMutationInvalidationKeys;

export function invalidateDocumentMutationQueries(
  queryClient: QueryClient,
  kind: DocumentMutationInvalidationKind,
  options?: { throwOnError?: boolean; settle?: boolean },
): Promise<unknown> {
  const calls = documentMutationInvalidationKeys[kind].map(queryKey =>
    options?.throwOnError
      ? queryClient.invalidateQueries({ queryKey }, { throwOnError: true })
      : queryClient.invalidateQueries({ queryKey }),
  );
  return options?.settle ? Promise.allSettled(calls) : Promise.all(calls);
}

export const workspaceContentQueryRoots = new Set<string>([
  queryKeys.documents.root[0],
  queryKeys.documents.tree[0],
  queryKeys.navigation.root[0],
  queryKeys.search.root[0],
  queryKeys.documents.trash[0],
  queryKeys.documents.versionsRoot[0],
  queryKeys.workspaceTags.root[0],
  queryKeys.documents.tagsRoot[0],
  queryKeys.documents.backlinksRoot[0],
]);
