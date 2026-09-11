import { createHash } from 'node:crypto';
import { parseEditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { agentOperations } from '../../../db/schema';
import { IdempotencyConflictError } from '../../knowledge/application/document-changes-errors';
import { DocumentService } from '../../knowledge/application/document-service';
import { DrizzleDocumentRepository } from '../../knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../knowledge/infrastructure/drizzle-document-write-adapter';
import {
  AgentPageOperations,
  PageTreeChangedError,
  agentPageRequestSchema,
  type AgentPageRequest,
} from '../application/agent-page-operations';
type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
function fingerprint(items: { id: string; parentId: string | null; revision: number; status: string }[]) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        items
          .map(item => [item.id, item.parentId, item.revision, item.status])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ),
    )
    .digest('hex');
}
class PreviewRollback {
  constructor(readonly preview: unknown) {}
}
export class DrizzleAgentPageOperations extends AgentPageOperations {
  constructor(private readonly db: DatabaseClient) {
    super();
  }
  private async perform(tx: Transaction, actor: ActorContext, request: AgentPageRequest) {
    const service = new DocumentService(new DrizzleDocumentRepository(tx), new DrizzleDocumentWriteAdapter(tx));
    const id = request.documentId as DocumentId;
    const now = new Date();
    const beforeTree = [...(await service.listTree(actor)), ...(await service.listTrash(actor))];
    const before =
      request.action === 'create'
        ? null
        : request.action === 'restore'
          ? (await service.listTrash(actor)).find(item => item.id === id)
          : await service.get(actor, id);
    const document =
      request.action === 'create'
        ? await service.create(actor, {
            id,
            title: request.title,
            parentId: request.parentId as DocumentId | null,
            content: parseEditorDocument(request.content),
            now,
          })
        : request.action === 'move'
          ? await service.move(actor, id, {
              baseRevision: request.baseRevision,
              targetParentId: request.targetParentId as DocumentId | null,
              beforeDocumentId: request.beforeDocumentId as DocumentId | null,
              now,
            })
          : request.action === 'trash'
            ? await service.trash(actor, id, { baseRevision: request.baseRevision, now })
            : await service.restoreFromTrash(actor, id, { baseRevision: request.baseRevision, now });
    const afterTree = [...(await service.listTree(actor)), ...(await service.listTrash(actor))];
    const path = (items: typeof beforeTree, targetId: string): string[] => {
      const titles: string[] = [];
      let item = items.find(item => item.id === targetId);
      const visited = new Set<string>();
      while (item && !visited.has(item.id)) {
        visited.add(item.id);
        titles.unshift(item.title);
        item = items.find(parent => parent.id === item!.parentId);
      }
      return titles;
    };
    const affectedPages = afterTree
      .filter(item => {
        const previous = beforeTree.find(before => before.id === item.id);
        return (
          !previous ||
          previous.revision !== item.revision ||
          previous.status !== item.status ||
          previous.parentId !== item.parentId
        );
      })
      .map(item => ({
        documentId: item.id,
        title: item.title,
        beforePath: path(beforeTree, item.id),
        afterPath: path(afterTree, item.id),
        beforeStatus: beforeTree.find(before => before.id === item.id)?.status ?? null,
        afterStatus: item.status,
      }));
    return {
      document,
      before,
      action: request.action,
      treeFingerprint: fingerprint(beforeTree),
      targetPath: path(afterTree, document.id),
      affectedPages,
    };
  }
  async preview(actor: ActorContext, raw: AgentPageRequest) {
    const request = agentPageRequestSchema.parse(raw);
    try {
      await this.db.transaction(async tx => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
        const preview = await this.perform(tx, actor, request);
        throw new PreviewRollback(preview);
      });
    } catch (error) {
      if (error instanceof PreviewRollback) return error.preview;
      throw error;
    }
    throw new Error('Preview rollback was not reached');
  }
  async apply(actor: ActorContext, operationKey: string, raw: AgentPageRequest, expectedTreeFingerprint?: string) {
    const request = agentPageRequestSchema.parse(raw);
    const hash = createHash('sha256').update(JSON.stringify({ request, expectedTreeFingerprint })).digest('hex');
    return this.db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
      const [existing] = await tx
        .select()
        .from(agentOperations)
        .where(
          and(
            eq(agentOperations.workspaceId, actor.workspaceId),
            eq(agentOperations.actorId, actor.userId),
            eq(agentOperations.operationKey, operationKey),
          ),
        );
      if (existing) {
        if (existing.requestHash !== hash) throw new IdempotencyConflictError();
        return { ...(existing.response as object), replayed: true };
      }
      if (expectedTreeFingerprint) {
        const current = new DocumentService(new DrizzleDocumentRepository(tx), new DrizzleDocumentWriteAdapter(tx));
        if (
          fingerprint([...(await current.listTree(actor)), ...(await current.listTrash(actor))]) !==
          expectedTreeFingerprint
        )
          throw new PageTreeChangedError();
      }
      const result = await this.perform(tx, actor, request);
      // Persist only identifiers/status in the independent receipt, not conversation content.
      const receipt = {
        documentId: result.document.id,
        resultingRevision: result.document.revision,
        action: request.action,
        status: result.document.status,
        replayed: false,
      };
      await tx.insert(agentOperations).values({
        workspaceId: actor.workspaceId,
        actorId: actor.userId,
        operationKey,
        requestHash: hash,
        response: receipt,
        createdAt: new Date(),
      });
      return receipt;
    });
  }
}
