import { CURRENT_CONTENT_SCHEMA_VERSION, type HtmlEmbedAttributes } from '@dontskb/editor';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { type AssetApi, createAssetApi } from '../assets/asset-api';
import { documentPaths } from '../documents/document-tree';
import type { DocumentApi } from '../documents/use-document';
import { useDocumentTree } from '../documents/use-document-tree';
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
  api: Pick<DocumentApi, 'createDocument' | 'listDocumentTree'>;
  assetApi?: AssetApi;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const client = useBackendClient();
  const assetApi = useMemo(() => providedAssetApi ?? createAssetApi(client), [client, providedAssetApi]);
  const queryClient = useQueryClient();
  const tree = useDocumentTree(api, { workspaceId });
  const destinations = useMemo(() => {
    const paths = documentPaths(tree.items, item => item.title);
    return tree.items.map(item => ({ id: item.id, title: paths.get(item.id)!.path }));
  }, [tree.items]);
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
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents.tree });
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
