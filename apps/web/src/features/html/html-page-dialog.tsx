import { CURRENT_CONTENT_SCHEMA_VERSION, type HtmlEmbedAttributes } from '@dontskb/editor';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';
import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { createAssetApi, type AssetApi } from '../assets/asset-api';
import type { DocumentApi } from '../documents/use-document';
import { documentTreeQueryKey } from '../workspace/use-document-tree';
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
  api: Pick<DocumentApi, 'createDocument'>;
  assetApi?: AssetApi;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const client = useApiClient();
  const assetApi = useMemo(() => providedAssetApi ?? createAssetApi(client), [client, providedAssetApi]);
  const queryClient = useQueryClient();
  const createdId = useRef<string | null>(null);
  const submit = async (attrs: HtmlEmbedAttributes, draft: HtmlDraft) => {
    const operationId = draft.creationId ?? crypto.randomUUID();
    await htmlDraftStore.put({ ...draft, creationId: operationId }, draft.revision);
    const document = await api.createDocument({
      operationId,
      title: draft.title.trim(),
      parentId: null,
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
      assetApi={assetApi}
      onSubmit={submit}
      onClose={() => {
        onClose();
        if (createdId.current) onCreated(createdId.current);
      }}
    />
  );
}
