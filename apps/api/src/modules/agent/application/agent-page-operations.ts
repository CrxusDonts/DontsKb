import type { ActorContext } from '@dontskb/shared';
import { z } from 'zod';
export const agentPageRequestSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create'),
      documentId: z.uuid(),
      title: z.string().min(1).max(300),
      parentId: z.uuid().nullable(),
      content: z.unknown(),
    })
    .strict(),
  z
    .object({
      action: z.literal('move'),
      documentId: z.uuid(),
      baseRevision: z.number().int().positive(),
      targetParentId: z.uuid().nullable(),
      beforeDocumentId: z.uuid().nullable(),
    })
    .strict(),
  z.object({ action: z.literal('trash'), documentId: z.uuid(), baseRevision: z.number().int().positive() }).strict(),
  z.object({ action: z.literal('restore'), documentId: z.uuid(), baseRevision: z.number().int().positive() }).strict(),
]);
export type AgentPageRequest = z.infer<typeof agentPageRequestSchema>;
export class PageTreeChangedError extends Error {
  constructor() {
    super('The page tree changed after this proposal was previewed.');
    this.name = 'PageTreeChangedError';
  }
}
export abstract class AgentPageOperations {
  abstract preview(actor: ActorContext, request: AgentPageRequest): Promise<unknown>;
  abstract apply(
    actor: ActorContext,
    operationKey: string,
    request: AgentPageRequest,
    expectedTreeFingerprint?: string,
  ): Promise<unknown>;
}
