import type { ActorContext } from '@dontskb/shared';
export interface CaptureDocumentLink {
  documentId: string;
  title: string;
  status: 'active' | 'trashed';
}
export interface CaptureDocumentPreview {
  captureId: string;
  captureRevision: number;
  title: string;
  markdown: string;
  parentId: string | null;
  sourceUrl: string | null;
  digest: string;
  clientOperationId: string;
}
export interface CaptureDocumentCommit {
  baseRevision: number;
  title: string;
  markdown: string;
  parentId: string | null;
  digest: string;
  clientOperationId: string;
}
export interface CaptureDocumentReceipt {
  captureId: string;
  documentId: string;
  captureRevision: number;
  webPath: string;
}
export interface CaptureDocumentPort {
  links(actor: ActorContext, id: string): Promise<CaptureDocumentLink[]>;
  link(actor: ActorContext, id: string, documentIds: string[]): Promise<CaptureDocumentLink[]>;
  unlink(actor: ActorContext, id: string, documentId: string): Promise<CaptureDocumentLink[]>;
  preview(
    actor: ActorContext,
    id: string,
    input: { baseRevision: number; title?: string | undefined; parentId: string | null },
  ): Promise<CaptureDocumentPreview>;
  createDocumentFromCapture(
    actor: ActorContext,
    id: string,
    input: CaptureDocumentCommit,
  ): Promise<CaptureDocumentReceipt>;
}
