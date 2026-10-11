import { z } from 'zod';
import { validColumnRatios } from './tiptap/columns';
import type { EditorBlock } from './content-schema';
import { assetBlockAttributesSchema, parseAssetBlockAttributes } from './tiptap/asset-block';
import { parseCalloutAttributes } from './tiptap/callout';
import { parseDiagramAttributes } from './tiptap/diagram';
import { parseHtmlEmbedAttributes } from './tiptap/html-embed';
import { parseInternalLinkAttributes } from './tiptap/internal-link';
import { validateTableAttributes } from './tiptap/table';
import { blockHeightSchema } from './tiptap/image-presentation';

export type TextProjectionMode = 'document' | 'search';

export interface ContentTypeDefinition {
  validateAttributes?: (node: EditorBlock) => void;
  ownText?: (node: EditorBlock, mode?: TextProjectionMode) => string;
  documentSeparator: string;
  searchable: boolean;
  linkSource: boolean;
  assetAttributes: readonly string[];
}

function definition(overrides: Partial<ContentTypeDefinition> = {}): ContentTypeDefinition {
  return { documentSeparator: '', searchable: false, linkSource: false, assetAttributes: [], ...overrides };
}

const textBlock = () => definition({ searchable: true, linkSource: true });
const container = () => definition({ documentSeparator: '\n' });

/** Node roles supplement the versioned ProseMirror schema; they do not define structure or defaults. */
export const CONTENT_TYPE_DEFINITIONS: Readonly<Record<string, ContentTypeDefinition>> = {
  doc: container(),
  text: definition({ ownText: node => node.text ?? '' }),
  // Existing document text omits these inline atoms; search includes their visible text.
  hardBreak: definition({ ownText: (_node, mode) => (mode === 'search' ? '\n' : '') }),
  internalLink: definition({
    validateAttributes: node => {
      parseInternalLinkAttributes(node.attrs);
    },
    ownText: (node, mode) => (mode === 'search' ? parseInternalLinkAttributes(node.attrs).label : ''),
  }),
  paragraph: textBlock(),
  heading: definition({
    searchable: true,
    linkSource: true,
    validateAttributes: node => {
      z.number().int().min(1).max(6).default(1).parse(node.attrs?.level);
    },
  }),
  codeBlock: definition({
    ...textBlock(),
    validateAttributes: node => {
      z.object({
        blockHeight: blockHeightSchema,
        widthPercent: z.number().int().min(20).max(100).optional(),
        alignment: z.enum(['left', 'center', 'right']).optional(),
      }).parse(node.attrs);
    },
  }),
  detailsSummary: textBlock(),
  bulletList: definition(),
  orderedList: definition(),
  taskList: definition(),
  listItem: definition(),
  taskItem: definition(),
  blockquote: definition(),
  horizontalRule: definition(),
  callout: definition({
    validateAttributes: node => {
      parseCalloutAttributes(node.attrs);
    },
  }),
  columns: definition({
    documentSeparator: '\n',
    validateAttributes: node => {
      z.object({
        ratios: z
          .unknown()
          .refine(
            value => Array.isArray(value) && [2, 3].includes(value.length) && validColumnRatios(value, value.length),
            'Invalid column layout.',
          ),
      }).parse(node.attrs);
    },
  }),
  column: container(),
  details: container(),
  detailsContent: container(),
  table: container(),
  tableRow: definition({ documentSeparator: '\t' }),
  tableCell: definition({ documentSeparator: '\n', validateAttributes: validateTableAttributes }),
  tableHeader: definition({ documentSeparator: '\n', validateAttributes: validateTableAttributes }),
  assetImage: definition({
    validateAttributes: node => {
      parseAssetBlockAttributes(node.attrs);
    },
    ownText: node => {
      const alt = node.attrs?.alt;
      return typeof alt === 'string' && alt.length > 0 ? alt : String(node.attrs?.filename ?? '');
    },
    searchable: true,
    assetAttributes: ['assetId'],
  }),
  attachment: definition({
    validateAttributes: node => {
      assetBlockAttributesSchema.parse(node.attrs);
    },
    ownText: node => String(node.attrs?.filename ?? ''),
    searchable: true,
    assetAttributes: ['assetId'],
  }),
  htmlEmbed: definition({
    validateAttributes: node => {
      parseHtmlEmbedAttributes(node.attrs);
    },
    ownText: node => {
      const { title, caption, filename } = parseHtmlEmbedAttributes(node.attrs);
      return [title, caption, filename].filter(value => value !== null && value !== '').join('\n');
    },
    searchable: true,
    assetAttributes: ['assetId'],
  }),
  diagram: definition({
    validateAttributes: node => {
      parseDiagramAttributes(node.attrs);
    },
    ownText: node => String(node.attrs?.title ?? '图表'),
    searchable: true,
    assetAttributes: ['sourceAssetId', 'previewAssetId'],
  }),
};

export function getContentTypeDefinition(type: string): ContentTypeDefinition | undefined {
  return Object.hasOwn(CONTENT_TYPE_DEFINITIONS, type) ? CONTENT_TYPE_DEFINITIONS[type] : undefined;
}

export function projectNodeText(node: EditorBlock, mode: TextProjectionMode): string {
  const nodeDefinition = getContentTypeDefinition(node.type);
  if (nodeDefinition?.ownText !== undefined) return nodeDefinition.ownText(node, mode);
  return (node.content ?? [])
    .map(child => projectNodeText(child, mode))
    .join(mode === 'document' ? (nodeDefinition?.documentSeparator ?? '') : '');
}
