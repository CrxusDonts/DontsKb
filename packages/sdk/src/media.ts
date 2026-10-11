import type { AssetMetadata } from './assets.js';
import { SdkError } from './errors.js';

/** Builders for media blocks used in intent edits. They emit data only; block IDs are
 * assigned server-side by the compile step and metadata validity is re-checked there. */
export type ImagePresentation = {
  widthPercent?: number;
  alignment?: 'left' | 'center' | 'right';
  blockHeight?: number | null;
};
export type MediaBlock = {
  type: 'assetImage' | 'diagram' | 'attachment' | 'htmlEmbed';
  attrs: Record<string, unknown>;
};

const ALIGNMENTS = new Set(['left', 'center', 'right']);
const IMAGE_MIME = /^image\/[a-z0-9][a-z0-9.+-]*$/i;

function metadataFields(asset: AssetMetadata): Record<string, unknown> {
  if (
    !asset ||
    typeof asset.id !== 'string' ||
    !asset.id ||
    typeof asset.filename !== 'string' ||
    !asset.filename ||
    typeof asset.mimeType !== 'string' ||
    !asset.mimeType ||
    !Number.isInteger(asset.size) ||
    asset.size < 0
  ) {
    throw new SdkError('invalid_input', 'Asset metadata requires id, filename, MIME type and non-negative size.');
  }
  return { assetId: asset.id, filename: asset.filename, mimeType: asset.mimeType, size: asset.size };
}

function presentation(options: ImagePresentation): Record<string, unknown> {
  if (
    options.widthPercent !== undefined &&
    (!Number.isInteger(options.widthPercent) || options.widthPercent < 20 || options.widthPercent > 100)
  ) {
    throw new SdkError('invalid_input', 'widthPercent must be an integer between 20 and 100.');
  }
  if (options.alignment !== undefined && !ALIGNMENTS.has(options.alignment)) {
    throw new SdkError('invalid_input', 'alignment must be left, center or right.');
  }
  if (
    options.blockHeight != null &&
    (!Number.isInteger(options.blockHeight) || options.blockHeight < 160 || options.blockHeight > 1600)
  ) {
    throw new SdkError('invalid_input', 'blockHeight must be null or an integer between 160 and 1600.');
  }
  return {
    ...(options.widthPercent === undefined ? {} : { widthPercent: options.widthPercent }),
    ...(options.alignment === undefined ? {} : { alignment: options.alignment }),
    ...(options.blockHeight === undefined ? {} : { blockHeight: options.blockHeight }),
  };
}

export function imageBlock(input: { asset: AssetMetadata; alt?: string | null } & ImagePresentation): MediaBlock {
  const { asset, alt } = input;
  if (!IMAGE_MIME.test(asset.mimeType)) throw new SdkError('invalid_input', 'Image blocks require an image asset.');
  return {
    type: 'assetImage',
    attrs: { ...metadataFields(asset), ...(alt === undefined ? {} : { alt }), ...presentation(input) },
  };
}

export function diagramBlock(
  input: { source: AssetMetadata; preview: AssetMetadata; title?: string } & ImagePresentation,
): MediaBlock {
  const { source, preview, title } = input;
  if (source.mimeType !== 'text/plain')
    throw new SdkError('invalid_input', 'Diagram source assets must be text/plain.');
  if (preview.mimeType !== 'image/png')
    throw new SdkError('invalid_input', 'Diagram preview assets must be image/png.');
  if (title !== undefined && (typeof title !== 'string' || title.length === 0 || title.length > 200)) {
    throw new SdkError('invalid_input', 'Diagram title must be a non-empty string of at most 200 characters.');
  }
  return {
    type: 'diagram',
    attrs: {
      sourceAssetId: source.id,
      previewAssetId: preview.id,
      ...(title === undefined ? {} : { title }),
      ...presentation(input),
    },
  };
}

export function attachmentBlock(input: { asset: AssetMetadata }): MediaBlock {
  return { type: 'attachment', attrs: metadataFields(input.asset) };
}

/** Patch for replacing an attachment through set_attributes: syncs the asset fields while
 * the server keeps the block ID and presentation attributes (such as alt) untouched. */
export function attachmentAttributesPatch(
  _current: Record<string, unknown>,
  asset: AssetMetadata,
): Record<string, unknown> {
  return metadataFields(asset);
}

export type HtmlPresentation = {
  title: string;
  caption?: string | null;
  height?: number;
  externalResources?: boolean;
} & ImagePresentation;

export function htmlBlock(input: { asset: AssetMetadata } & HtmlPresentation): MediaBlock {
  const metadata = metadataFields(input.asset);
  if (input.asset.mimeType !== 'text/html' || input.asset.size <= 0 || input.asset.size > 5 * 1024 * 1024)
    throw new SdkError('invalid_input', 'HTML blocks require a text/html asset of at most 5 MiB.');
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200)
    throw new SdkError('invalid_input', 'HTML title must be non-blank and at most 200 characters.');
  const caption = input.caption ?? null;
  const height = input.height ?? 420;
  const externalResources = input.externalResources ?? true;
  if (caption !== null && (typeof caption !== 'string' || caption.length > 2000))
    throw new SdkError('invalid_input', 'HTML caption accepts at most 2000 characters.');
  if (!Number.isInteger(height) || height < 280 || height > 960)
    throw new SdkError('invalid_input', 'HTML height must be an integer between 280 and 960.');
  if (typeof externalResources !== 'boolean')
    throw new SdkError('invalid_input', 'externalResources must be a boolean.');
  return {
    type: 'htmlEmbed',
    attrs: { ...metadata, title: input.title, caption, height, externalResources, ...presentation(input) },
  };
}
