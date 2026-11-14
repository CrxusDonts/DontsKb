import { BackendApiError, type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';
import { type EditorDocument, parseEditorDocument } from '@dontskb/editor';
import { pagePaths } from '../../../ui/page-paths';

type Schemas = BackendComponents['schemas'];
export type DocumentLink = { documentId: string; title: string; status: 'active' | 'trashed' };
export interface DocumentPreview {
  captureId: string;
  captureRevision: number;
  title: string;
  parentId: string | null;
  digest: string;
  clientOperationId: string;
  content?: EditorDocument;
  /** Deferred Agent fixtures only; Java previews always carry native content. */
  markdown?: string;
  sourceUrl?: string | null;
}
export type DocumentReceipt = { captureId: string; documentId: string; captureRevision: number; webPath: string };
export interface CaptureDocumentApi {
  pages(): Promise<{ id: string; title: string }[]>;
  preview(
    id: string,
    input: { baseRevision: number; title?: string; parentId?: string | null },
  ): Promise<DocumentPreview>;
  create(id: string, preview: DocumentPreview): Promise<DocumentReceipt>;
  link(id: string, documentIds: string[]): Promise<DocumentLink[]>;
  unlink(id: string, documentId: string): Promise<DocumentLink[]>;
}
export class DocumentPreviewConflict extends Error {}
export class DocumentCreateUnknown extends Error {}
class DocumentCreateRejected extends Error {}
function links(values: Schemas['CaptureDocumentReference'][]): DocumentLink[] {
  return values.map(value => ({
    documentId: value.id,
    title: value.title,
    status: value.trashed ? 'trashed' : 'active',
  }));
}
export function capturePreviewContent(value: Schemas['CapturePreview']): EditorDocument {
  if (value.content.schemaVersion !== 4) throw new Error('服务器预览正文版本尚未支持，请保留材料并重试。');
  return parseEditorDocument(value.content.editor);
}
export function createCaptureDocumentApi(client: ReturnType<typeof createBackendClient>): CaptureDocumentApi {
  const read = async <T>(request: Promise<{ data?: T; error?: unknown; response: Response }>) => {
    const result = await request;
    if (result.response.status === 409)
      throw new DocumentPreviewConflict('卡片或目标页面已变化，请刷新并重新生成预览。');
    return backendData(result);
  };
  const changeLinks = async (id: string, change: (ids: string[]) => string[]) => {
    const current = await read(client.GET('/api/v1/captures/{id}', { params: { path: { id } } }));
    const updated = await read(
      client.PUT('/api/v1/captures/{id}/document-links', {
        params: { path: { id } },
        body: { baseRevision: current.revision, documentIds: change(current.linkedDocuments.map(value => value.id)) },
      }),
    );
    return links(updated.linkedDocuments);
  };
  return {
    async pages() {
      return pagePaths(await read(client.GET('/api/v1/document-tree')));
    },
    async preview(id, input) {
      const value = await read(
        client.POST('/api/v1/captures/document-previews', {
          body: {
            clientOperationId: crypto.randomUUID(),
            mode: 'create',
            items: [{ id, baseRevision: input.baseRevision }],
            title: input.title ?? '',
            parentId: input.parentId ?? null,
          },
        }),
      );
      const selected = value.items.find(item => item.id === id);
      if (!selected) throw new Error('服务器预览缺少所选材料，请重新读取。');
      return {
        captureId: id,
        captureRevision: selected.baseRevision,
        title: value.title,
        parentId: value.parentId,
        digest: value.digest,
        clientOperationId: value.id,
        content: capturePreviewContent(value),
      };
    },
    async create(id, preview) {
      try {
        const result = await client.POST('/api/v1/captures/document-previews/{id}/confirm', {
          params: { path: { id: preview.clientOperationId } },
          body: { digest: preview.digest },
        });
        if (result.response.status === 409)
          throw new DocumentPreviewConflict('预览已失效或材料已变化，请重新生成后确认。');
        if (
          result.response.status >= 400 &&
          result.response.status < 500 &&
          ![408, 429].includes(result.response.status)
        ) {
          try {
            backendData(result);
          } catch (error) {
            throw new DocumentCreateRejected(
              error instanceof BackendApiError ? error.desc : '创建被拒绝，请重新加载材料。',
            );
          }
        }
        const receipt = backendData(result);
        const changed = receipt.items.find(item => item.id === id);
        if (!changed) throw new Error('创建回执缺少所选材料。');
        return {
          captureId: id,
          documentId: receipt.documentId,
          captureRevision: changed.revision,
          webPath: `/documents/${receipt.documentId}`,
        };
      } catch (error) {
        if (error instanceof DocumentPreviewConflict || error instanceof DocumentCreateRejected) throw error;
        throw new DocumentCreateUnknown('尚未确认创建结果，请用同一预览重试。');
      }
    },
    link: (id, documentIds) => changeLinks(id, ids => [...new Set([...ids, ...documentIds])]),
    unlink: (id, documentId) => changeLinks(id, ids => ids.filter(value => value !== documentId)),
  };
}
