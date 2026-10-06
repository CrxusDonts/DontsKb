import type { ActorContext, DocumentId } from '@dontskb/shared';

export interface NavigationDocument {
  documentId: string;
  title: string;
  previewText?: string;
  updatedAt: Date;
}
export interface DocumentNavigation {
  favorites: readonly NavigationDocument[];
  recent: readonly NavigationDocument[];
}
export interface NavigationRepository {
  list(actor: ActorContext): Promise<DocumentNavigation>;
  update(actor: ActorContext, documentId: DocumentId, change: { favorite?: boolean; visited?: true }): Promise<boolean>;
}
