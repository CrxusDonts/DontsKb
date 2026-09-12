import { Node } from '@tiptap/core';
import { z } from 'zod';

export const internalLinkAttributesSchema = z
  .object({
    targetDocumentId: z.uuid(),
    targetBlockId: z.string().nullable(),
    label: z.string().refine(value => value.trim().length > 0, 'label must not be blank'),
  })
  .strict();

export type InternalLinkAttributes = z.infer<typeof internalLinkAttributesSchema>;

export function parseInternalLinkAttributes(value: unknown): InternalLinkAttributes {
  return internalLinkAttributesSchema.parse(value);
}

function internalLinkHref({ targetDocumentId, targetBlockId }: InternalLinkAttributes): string {
  if (targetBlockId === null) {
    return `/documents/${targetDocumentId}`;
  }
  return `/documents/${targetDocumentId}?block=${encodeURIComponent(targetBlockId)}`;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    internalLink: {
      insertInternalLink: (attributes: InternalLinkAttributes) => ReturnType;
    };
  }
}

export const InternalLink = Node.create({
  name: 'internalLink',

  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      targetDocumentId: { default: null },
      targetBlockId: { default: null },
      label: { default: null },
    };
  },

  renderHTML({ node }) {
    const attributes = parseInternalLinkAttributes(node.attrs);
    return [
      'a',
      {
        href: internalLinkHref(attributes),
        'data-internal-link': '',
        'data-target-document-id': attributes.targetDocumentId,
        ...(attributes.targetBlockId === null ? {} : { 'data-target-block-id': attributes.targetBlockId }),
      },
      attributes.label,
    ];
  },

  addCommands() {
    return {
      insertInternalLink:
        (attributes: InternalLinkAttributes) =>
        ({ commands }) =>
          commands.insertContent([
            { type: this.name, attrs: parseInternalLinkAttributes(attributes) },
            { type: 'text', text: ' ' },
          ]),
    };
  },
});
