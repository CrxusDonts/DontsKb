export type CaptureKind = 'note' | 'link' | 'quote' | 'image';

export type CaptureSource = 'web' | 'cli' | 'extension';

export type CapturePreviewStatus = 'pending' | 'ready' | 'unavailable';

export type CaptureOrganizationState = 'pending' | 'organized' | 'archived';

export interface Capture {
  organizationState: CaptureOrganizationState;
  archivedFrom: 'pending' | 'organized' | null;
  id: string;
  workspaceId: string;
  actorId: string;
  clientOperationId: string;
  kind: CaptureKind;
  source: CaptureSource;
  rawText: string;
  sourceUrl: string | null;
  userTitle: string | null;
  note: string | null;
  previewTitle: string | null;
  previewDescription: string | null;
  previewSiteName: string | null;
  previewImageAssetId: string | null;
  previewStatus: CapturePreviewStatus;
  previewSourceRevision: number | null;
  revision: number;
  trashedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCaptureInput {
  id: string;
  workspaceId: string;
  actorId: string;
  clientOperationId: string;
  kind: CaptureKind;
  rawText: string;
  sourceUrl: string | null;
  userTitle: string | null;
  note: string | null;
  source: CaptureSource;
  now: Date;
}

export interface UpdateCaptureInput {
  kind?: CaptureKind;
  rawText?: string;
  sourceUrl?: string | null;
  userTitle?: string | null;
  note?: string | null;
  baseRevision: number;
  now: Date;
}

export type CapturePreview = {
  title: string | null;
  description: string | null;
  siteName: string | null;
  imageAssetId?: string | null;
};

export function firstNonEmptyLine(value: string): string | null {
  return (
    value
      .split(/\r?\n/u)
      .map(line => line.trim())
      .find(line => line.length > 0) ?? null
  );
}

export const captureDisplayTitle = (capture: Capture): string =>
  capture.userTitle ?? capture.previewTitle ?? firstNonEmptyLine(capture.rawText) ?? capture.sourceUrl ?? '无标题卡片';

export function classifyCapture(rawText: string): { kind: CaptureKind; sourceUrl: string | null } {
  const sourceUrl = rawText.trim();
  if (!sourceUrl || /\s/u.test(sourceUrl)) return { kind: 'note', sourceUrl: null };

  try {
    const url = new URL(sourceUrl);
    if (url.protocol === 'http:' || url.protocol === 'https:') return { kind: 'link', sourceUrl };
  } catch {
    // A malformed URL is ordinary capture text.
  }

  return { kind: 'note', sourceUrl: null };
}

export function createCapture(input: CreateCaptureInput): Capture {
  return {
    id: input.id,
    workspaceId: input.workspaceId,
    actorId: input.actorId,
    clientOperationId: input.clientOperationId,
    kind: input.kind,
    source: input.source,
    rawText: input.rawText,
    sourceUrl: input.sourceUrl,
    userTitle: input.userTitle,
    note: input.note,
    previewTitle: null,
    previewDescription: null,
    previewSiteName: null,
    previewImageAssetId: null,
    previewStatus: 'pending',
    previewSourceRevision: null,
    organizationState: 'pending',
    archivedFrom: null,
    revision: 1,
    trashedAt: null,
    createdAt: new Date(input.now),
    updatedAt: new Date(input.now),
  };
}

export function applyPreview(capture: Capture, preview: CapturePreview, now: Date): Capture & { displayTitle: string } {
  const updated: Capture = {
    ...capture,
    previewTitle: preview.title,
    previewDescription: preview.description,
    previewSiteName: preview.siteName,
    previewImageAssetId: preview.imageAssetId ?? null,
    previewStatus: 'ready',
    previewSourceRevision: capture.revision,
    updatedAt: new Date(now),
  };
  return { ...updated, displayTitle: captureDisplayTitle(updated) };
}
