import { randomUUID } from 'node:crypto';
import type { EditorBlock } from '@dontskb/editor';
import { toMarkdown } from '@dontskb/editor/markdown';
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
    markdown: captureText(250000),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    clientOperationId: z.uuid(),
  })
  .strict();
export const captureDocumentLinkSchema = z.object({ documentIds: z.array(z.uuid()).min(1).max(50) }).strict();
export function buildCaptureDocumentMarkdown(
  capture: { rawText: string; note: string | null; sourceUrl: string | null },
  assetIds: string[],
): string {
  const blocks: EditorBlock[] = [];
  const block = (type: string, content: EditorBlock[], attrs: Record<string, unknown> = {}): EditorBlock => ({
    type,
    attrs: { blockId: randomUUID(), ...attrs },
    content,
  });
  const plain = (value: string): EditorBlock[] =>
    value
      .split(/\r\n|\r|\n/)
      .flatMap((line, index) => [
        ...(index ? [{ type: 'hardBreak' }] : []),
        ...(line ? [{ type: 'text', text: line }] : []),
      ]);
  const section = (title: string, content: EditorBlock[]) => {
    blocks.push(block('heading', [{ type: 'text', text: title }], { level: 2 }), ...content);
  };
  if (capture.note) section('我的备注', [block('paragraph', plain(capture.note))]);
  if (capture.rawText) section('原始输入', [block('paragraph', plain(capture.rawText))]);
  if (assetIds.length)
    section(
      '附件',
      assetIds.map((id, index) =>
        block('paragraph', [
          {
            type: 'text',
            text: `收集附件 ${index + 1}`,
            marks: [{ type: 'link', attrs: { href: `https://capture-assets.invalid/${id}` } }],
          },
        ]),
      ),
    );
  if (capture.sourceUrl)
    section('来源', [
      block('paragraph', [
        { type: 'text', text: '原始链接', marks: [{ type: 'link', attrs: { href: capture.sourceUrl } }] },
      ]),
    ]);
  return toMarkdown(
    { type: 'doc', content: blocks },
    {
      assetHref: id => `https://capture-assets.invalid/${id}`,
      documentHref: id => `https://capture-documents.invalid/${id}`,
    },
  ).markdown;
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
