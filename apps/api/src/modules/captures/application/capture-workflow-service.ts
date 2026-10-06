import type { ActorContext } from '@dontskb/shared';
import { z } from 'zod';
import type { CaptureWorkflowPort } from './capture-workflow-port';
import { parseCaptureInput } from './capture-service';
const selection = z
  .array(z.object({ id: z.uuid(), baseRevision: z.number().int().positive().max(2147483646) }).strict())
  .min(1)
  .max(50)
  .refine(items => new Set(items.map(item => item.id)).size === items.length, 'Duplicate captures.');
export const captureBatchSchema = z
  .object({
    clientOperationId: z.uuid(),
    items: selection,
    action: z.enum(['archive', 'restore', 'link']),
    documentId: z.uuid().optional(),
  })
  .strict()
  .refine(input => (input.action === 'link' ? !!input.documentId : input.documentId === undefined));
export const captureMergeSchema = z
  .object({
    clientOperationId: z.uuid(),
    items: selection,
    title: z.string().trim().min(1).max(500),
    parentId: z.uuid().nullable(),
  })
  .strict();
export const captureMergeCommitSchema = z
  .object({ clientOperationId: z.uuid(), digest: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export class CaptureWorkflowService {
  constructor(readonly port: CaptureWorkflowPort) {}
  batch(actor: ActorContext, raw: unknown) {
    return this.port.batch(actor, parseCaptureInput(captureBatchSchema, raw));
  }
  preview(actor: ActorContext, raw: unknown) {
    return this.port.mergePreview(actor, parseCaptureInput(captureMergeSchema, raw));
  }
  commit(actor: ActorContext, raw: unknown) {
    const input = parseCaptureInput(captureMergeCommitSchema, raw);
    return this.port.mergeCommit(actor, input.clientOperationId, input.digest);
  }
}
