import type { ActorContext } from '@dontskb/shared';
import { z } from 'zod';
import type { CaptureDocumentPort } from './capture-document-port';
import { captureRevisionSchema, captureText, parseCaptureInput } from './capture-service';

const title = z.string().trim().min(1).max(500);
export const captureDocumentPreviewSchema = captureRevisionSchema
  .extend({ title: title.optional(), parentId: z.uuid().nullable().default(null) })
  .strict();
export const captureDocumentCommitSchema = captureRevisionSchema
  .extend({
    title,
    parentId: z.uuid().nullable(),
    markdown: captureText(100000),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    clientOperationId: z.uuid(),
  })
  .strict();
export const captureDocumentLinkSchema = z.object({ documentIds: z.array(z.uuid()).min(1).max(50) }).strict();
const literal = (text: string) => text.replace(/([\\`*_{}\[\]()#+.!<>|~-])/g, '\\$1');
export function buildCaptureDocumentMarkdown(
  capture: { rawText: string; note: string | null; sourceUrl: string | null },
  assetIds: string[],
): string {
  const sections: string[] = [];
  if (capture.note) sections.push(`## 我的备注\n\n${literal(capture.note)}`);
  if (capture.rawText) sections.push(`## 原始输入\n\n${literal(capture.rawText)}`);
  if (assetIds.length)
    sections.push(
      `## 附件\n\n${assetIds.map((id, index) => `[收集附件 ${index + 1}](https://capture-assets.invalid/${id})`).join('\n\n')}`,
    );
  if (capture.sourceUrl)
    sections.push(
      `## 来源\n\n[原始链接](<${capture.sourceUrl.replace(/[<>\s()]/g, char => encodeURIComponent(char).replace('(', '%28').replace(')', '%29'))}>)`,
    );
  return sections.join('\n\n');
}
export class CaptureDocumentService {
  constructor(private readonly port: CaptureDocumentPort) {}
  links(actor: ActorContext, id: string) {
    parseCaptureInput(z.uuid(), id);
    return this.port.links(actor, id);
  }
  link(actor: ActorContext, id: string, raw: unknown) {
    parseCaptureInput(z.uuid(), id);
    return this.port.link(actor, id, parseCaptureInput(captureDocumentLinkSchema, raw).documentIds);
  }
  unlink(actor: ActorContext, id: string, documentId: string) {
    parseCaptureInput(z.uuid(), id);
    parseCaptureInput(z.uuid(), documentId);
    return this.port.unlink(actor, id, documentId);
  }
  preview(actor: ActorContext, id: string, raw: unknown) {
    parseCaptureInput(z.uuid(), id);
    return this.port.preview(actor, id, parseCaptureInput(captureDocumentPreviewSchema, raw));
  }
  create(actor: ActorContext, id: string, raw: unknown) {
    parseCaptureInput(z.uuid(), id);
    return this.port.createDocumentFromCapture(actor, id, parseCaptureInput(captureDocumentCommitSchema, raw));
  }
}
