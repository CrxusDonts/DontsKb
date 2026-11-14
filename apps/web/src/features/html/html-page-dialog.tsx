import { CURRENT_CONTENT_SCHEMA_VERSION, type HtmlEmbedAttributes } from '@dontskb/editor';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { type AssetApi, createAssetApi } from '../assets/asset-api';
import type { DocumentApi } from '../documents/use-document';
import { documentAncestors } from '../workspace/navigation/document-breadcrumbs';
import { type DocumentTreeItem } from '../workspace/tree/document-tree';
import { documentTreeQueryKey } from '../workspace/tree/use-document-tree';
import { HtmlDialog } from './html-dialog';
import { type HtmlDraft, htmlDraftStore } from './html-draft-store';

export function HtmlPageDialog({
  workspaceId,
  api,
  onClose,
  onCreated,
  assetApi: providedAssetApi,
}: {
  workspaceId: string;
  api: Pick<DocumentApi, 'createDocument'> & Partial<Pick<DocumentApi, 'listDocumentTree'>>;
  assetApi?: AssetApi;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const client = useBackendClient();
  const assetApi = useMemo(() => providedAssetApi ?? createAssetApi(client), [client, providedAssetApi]);
  const queryClient = useQueryClient();
  const tree = useQuery({
    queryKey: documentTreeQueryKey,
    queryFn: () => api.listDocumentTree?.() ?? [],
    enabled: !!api.listDocumentTree,
    staleTime: 30_000,
  });
  const items = (tree.data ?? []) as readonly DocumentTreeItem[];
  const destinations = items
    .filter(item => item.workspaceId === workspaceId)
    .map(item => ({
      id: item.id,
      title: [...documentAncestors(items, item.id).map(parent => parent.title), item.title].join(' / '),
    }));
  const createdId = useRef<string | null>(null);
  const submit = async (attrs: HtmlEmbedAttributes, draft: HtmlDraft) => {
    const operationId = draft.creationId ?? crypto.randomUUID();
    await htmlDraftStore.put({ ...draft, creationId: operationId }, draft.revision);
    const document = await api.createDocument({
      operationId,
      title: draft.title.trim(),
      parentId: draft.parentId ?? null,
      content: { type: 'doc', content: [{ type: 'htmlEmbed', attrs: { ...attrs, blockId: operationId } }] },
    });
    // The server acknowledgment is the boundary. Navigation failure must not create another page.
    queryClient.setQueryData(queryKeys.documents.detail(document.id), {
      ...document,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    });
    void queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
    createdId.current = document.id;
  };
  return (
    <HtmlDialog
      draftKey={`html:${workspaceId}:new-page`}
      mode="save"
      destinations={destinations}
      assetApi={assetApi}
      onSubmit={submit}
      onClose={() => {
        onClose();
        if (createdId.current) onCreated(createdId.current);
      }}
    />
  );
}
