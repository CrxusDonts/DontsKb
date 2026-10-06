import type { ActorContext, DocumentId } from '@dontskb/shared';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { documentNavigation, documents } from '../../../db/schema';
import type { NavigationRepository } from '../domain/navigation-repository';
import { documentPreviewSelection } from './document-preview-selection';

export class DrizzleNavigationRepository implements NavigationRepository {
  constructor(private readonly db: DatabaseClient) {}
  async list(actor: ActorContext) {
    const selection = {
      documentId: documents.id,
      title: documents.title,
      updatedAt: documents.updatedAt,
      previewText: documentPreviewSelection,
    };
    const scope = and(
      eq(documentNavigation.workspaceId, actor.workspaceId),
      eq(documentNavigation.userId, actor.userId),
      eq(documents.status, 'active'),
    );
    const join = and(
      eq(documents.id, documentNavigation.documentId),
      eq(documents.workspaceId, documentNavigation.workspaceId),
    );
    const [favorites, recent] = await Promise.all([
      this.db
        .select(selection)
        .from(documentNavigation)
        .innerJoin(documents, join)
        .where(and(scope, isNotNull(documentNavigation.favoritedAt)))
        .orderBy(desc(documentNavigation.favoritedAt), desc(documents.id)),
      this.db
        .select(selection)
        .from(documentNavigation)
        .innerJoin(documents, join)
        .where(and(scope, isNotNull(documentNavigation.visitedAt)))
        .orderBy(desc(documentNavigation.visitedAt), desc(documents.id))
        .limit(20),
    ]);
    return { favorites, recent };
  }
  async update(actor: ActorContext, documentId: DocumentId, change: { favorite?: boolean; visited?: true }) {
    return this.db.transaction(async transaction => {
      const [document] = await transaction
        .select({ id: documents.id })
        .from(documents)
        .where(
          and(
            eq(documents.workspaceId, actor.workspaceId),
            eq(documents.id, documentId),
            eq(documents.status, 'active'),
          ),
        )
        .for('update');
      if (!document) return false;
      const update = {
        ...(change.favorite === undefined ? {} : { favoritedAt: change.favorite ? new Date() : null }),
        ...(change.visited ? { visitedAt: new Date() } : {}),
      };
      await transaction
        .insert(documentNavigation)
        .values({ ...actor, documentId, ...update })
        .onConflictDoUpdate({
          target: [documentNavigation.workspaceId, documentNavigation.userId, documentNavigation.documentId],
          set: update,
        });
      return true;
    });
  }
}
