import { createHash, randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { z } from 'zod';
import { type Capture, captureDisplayTitle, classifyCapture, createCapture } from '../domain/capture';
import type {
  CaptureDetail,
  CaptureListInput,
  CaptureListing,
  CapturePage,
  CaptureReceipt,
  CaptureStore,
} from './capture-ports';

export type { CaptureDetail, CaptureListInput, CapturePage, CaptureReceipt } from './capture-ports';

export class CaptureOperationConflictError extends Error {}
export class CaptureAccessDeniedError extends Error {}
export class CaptureNotFoundError extends Error {}
export class CaptureRevisionConflictError extends Error {}
export class CaptureAssetNotFoundError extends Error {}
export class InvalidCaptureRequestError extends Error {}

export const captureText = (max: number) =>
  z
    .string()
    .refine(
      value => [...value].length <= max && !value.includes('\0'),
      `Text exceeds ${max} Unicode code points or contains NUL.`,
    );
const optionalText = (max: number) => captureText(max).optional();
const sourceUrlSchema = captureText(4096).refine(value => {
  try {
    const url = new URL(value);
    return /^(http|https):$/.test(url.protocol) && !/\s/u.test(value) && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Expected an HTTP(S) URL without credentials.');
export const createCaptureRequestSchema = z
  .object({
    clientOperationId: z.uuid(),
    rawText: captureText(20000),
    source: z.enum(['web', 'cli', 'extension']),
    sourceUrl: sourceUrlSchema.optional(),
    userTitle: optionalText(300),
    note: optionalText(10000),
    assetIds: z.array(z.uuid()).max(20).optional(),
    browserPreview: z
      .object({ title: optionalText(300), description: optionalText(2000), siteName: optionalText(200) })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    value => value.rawText.trim().length > 0 || !!value.sourceUrl || (value.assetIds?.length ?? 0) > 0,
    'Capture is empty.',
  );
export const updateCaptureRequestSchema = z
  .object({
    baseRevision: z.number().int().positive().max(2147483646),
    userTitle: captureText(300).nullable().optional(),
    note: captureText(10000).nullable().optional(),
  })
  .strict()
  .refine(value => value.userTitle !== undefined || value.note !== undefined, 'No update fields.');
export const captureRevisionSchema = z.object({ baseRevision: z.number().int().positive().max(2147483646) }).strict();
export const captureListSchema = z
  .object({
    organizationState: z.enum(['pending', 'organized', 'archived']).optional(),
    trashed: z.boolean().optional(),
    unorganized: z.boolean().optional(),
    kind: z.enum(['note', 'link', 'quote', 'image']).optional(),
    source: z.enum(['web', 'cli', 'extension']).optional(),
    query: optionalText(200),
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export type CreateCaptureRequest = Omit<z.infer<typeof createCaptureRequestSchema>, 'assetIds'> & {
  assetIds?: readonly string[] | undefined;
};

export type UpdateCaptureRequest = z.infer<typeof updateCaptureRequestSchema>;
export function parseCaptureInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new InvalidCaptureRequestError('Invalid capture request.');
  return result.data;
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const nullableText = (value: string | null | undefined) => value?.trim() || null;
export function captureReceipt(capture: Capture, duplicateUrl = false): CaptureReceipt {
  return {
    captureId: capture.id,
    revision: capture.revision,
    previewStatus: capture.previewStatus,
    duplicateUrl,
    webPath: `/captures/${capture.id}`,
  };
}
const cursorSchema = z
  .object({ createdAt: z.iso.datetime(), captureId: z.uuid(), scopeHash: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export class CaptureService {
  constructor(private readonly repository: CaptureStore) {}
  private async authorize(actor: ActorContext) {
    if (!(await this.repository.isMember(actor))) throw new CaptureAccessDeniedError();
  }
  async create(actor: ActorContext, input: CreateCaptureRequest): Promise<CaptureReceipt> {
    return (await this.createWithOutcome(actor, input)).receipt;
  }
  async createWithOutcome(actor: ActorContext, raw: CreateCaptureRequest, sessionId?: string) {
    await this.authorize(actor);
    const input = parseCaptureInput(createCaptureRequestSchema, raw);
    const classified = classifyCapture(input.rawText);
    const sourceUrl = input.sourceUrl ?? classified.sourceUrl;
    if (sourceUrl !== null) parseCaptureInput(sourceUrlSchema, sourceUrl);
    const kind =
      classified.kind === 'link' || (!input.rawText.trim() && sourceUrl)
        ? 'link'
        : sourceUrl
          ? 'quote'
          : !input.rawText.trim() && input.assetIds?.length
            ? 'image'
            : 'note';
    const normalized = {
      rawText: input.rawText,
      sourceUrl,
      source: input.source,
      userTitle: nullableText(input.userTitle),
      note: nullableText(input.note),
      assetIds: [...new Set(input.assetIds ?? [])].sort(),
      browserPreview: {
        title: nullableText(input.browserPreview?.title),
        description: nullableText(input.browserPreview?.description),
        siteName: nullableText(input.browserPreview?.siteName),
      },
    };
    const capture = createCapture({
      ...normalized,
      kind,
      clientOperationId: input.clientOperationId,
      id: randomUUID(),
      actorId: actor.userId,
      workspaceId: actor.workspaceId,
      now: new Date(),
    });
    capture.previewTitle = normalized.browserPreview.title;
    capture.previewDescription = normalized.browserPreview.description;
    capture.previewSiteName = normalized.browserPreview.siteName;
    capture.previewStatus = kind === 'link' ? 'pending' : 'ready';
    return this.repository.create(capture, hash(normalized), normalized.assetIds, sessionId);
  }
  private async detail(capture: Capture | CaptureListing): Promise<CaptureDetail> {
    return {
      ...capture,
      displayTitle:
        capture.userTitle ??
        ('enrichment' in capture
          ? (capture.enrichment as import('./capture-enrichment-ports').CaptureEnrichmentSummary | null)?.title
          : null) ??
        captureDisplayTitle(capture),
      assetIds:
        'assetIds' in capture ? capture.assetIds : await this.repository.assetIds(capture.workspaceId, capture.id),
    };
  }
  async get(actor: ActorContext, id: string): Promise<CaptureDetail> {
    await this.authorize(actor);
    parseCaptureInput(z.uuid(), id);
    const capture = await this.repository.findById(actor.workspaceId, id);
    if (!capture || capture.actorId !== actor.userId) throw new CaptureNotFoundError();
    return this.detail(capture);
  }
  async list(actor: ActorContext, raw: CaptureListInput = {}): Promise<CapturePage> {
    await this.authorize(actor);
    const input = parseCaptureInput(captureListSchema, raw);
    const scope = {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      organizationState: input.organizationState ?? null,
      trashed: input.trashed ?? false,
      unorganized: input.unorganized ?? false,
      kind: input.kind ?? null,
      source: input.source ?? null,
      query: input.query?.trim() ?? '',
    };
    const scopeHash = hash(scope);
    let cursor: { createdAt: Date; captureId: string } | undefined;
    if (input.cursor !== undefined) {
      try {
        const bytes = Buffer.from(input.cursor, 'base64url');
        if (!input.cursor || bytes.toString('base64url') !== input.cursor) throw new Error();
        const parsed = cursorSchema.parse(JSON.parse(bytes.toString('utf8')));
        if (parsed.scopeHash !== scopeHash || new Date(parsed.createdAt).toISOString() !== parsed.createdAt)
          throw new Error();
        cursor = { createdAt: new Date(parsed.createdAt), captureId: parsed.captureId };
      } catch {
        throw new InvalidCaptureRequestError('Invalid capture cursor.');
      }
    }
    const limit = input.limit ?? 20;
    const rows = await this.repository.list(actor, {
      ...(input.organizationState ? { organizationState: input.organizationState } : {}),
      trashed: scope.trashed,
      unorganized: scope.unorganized,
      query: scope.query,
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.source ? { source: input.source } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: await Promise.all(page.map(capture => this.detail(capture))),
      nextCursor:
        rows.length > limit && last
          ? Buffer.from(
              JSON.stringify({ createdAt: last.createdAt.toISOString(), captureId: last.id, scopeHash }),
            ).toString('base64url')
          : null,
    };
  }
  async update(actor: ActorContext, id: string, raw: UpdateCaptureRequest): Promise<CaptureReceipt> {
    await this.authorize(actor);
    parseCaptureInput(z.uuid(), id);
    const input = parseCaptureInput(updateCaptureRequestSchema, raw);
    return this.repository.update(actor, id, input.baseRevision, {
      ...(input.userTitle !== undefined ? { userTitle: nullableText(input.userTitle) } : {}),
      ...(input.note !== undefined ? { note: nullableText(input.note) } : {}),
      updatedAt: new Date(),
    });
  }
  async trash(actor: ActorContext, id: string, baseRevision: number) {
    return this.setTrashed(actor, id, baseRevision, true);
  }
  async restore(actor: ActorContext, id: string, baseRevision: number) {
    return this.setTrashed(actor, id, baseRevision, false);
  }
  private async setTrashed(actor: ActorContext, id: string, baseRevision: number, trashed: boolean) {
    await this.authorize(actor);
    parseCaptureInput(z.uuid(), id);
    parseCaptureInput(captureRevisionSchema, { baseRevision });
    const now = new Date();
    return this.repository.update(actor, id, baseRevision, { trashedAt: trashed ? now : null, updatedAt: now });
  }
}
