import { Node } from '@tiptap/core';
import { z } from 'zod';

export const calloutKindSchema = z.enum(['note', 'tip', 'warning']);

export const calloutAttributesSchema = z
  .object({
    blockId: z.string().refine(value => value.trim().length > 0, 'blockId must not be blank'),
    kind: calloutKindSchema,
  })
  .strict();

export type CalloutKind = z.infer<typeof calloutKindSchema>;
export type CalloutAttributes = z.infer<typeof calloutAttributesSchema>;

export function parseCalloutAttributes(value: unknown): CalloutAttributes {
  return calloutAttributesSchema.parse(value);
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      blockId: { default: null },
      kind: { default: 'note' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'aside[data-callout-kind]',
        getAttrs: element => {
          if (!(element instanceof HTMLElement)) return false;
          const result = calloutKindSchema.safeParse(element.dataset.calloutKind);
          return result.success ? { kind: result.data } : false;
        },
      },
    ];
  },

  renderHTML({ node }) {
    const attributes = parseCalloutAttributes(node.attrs);
    return [
      'aside',
      {
        'data-blockid': attributes.blockId,
        'data-callout-kind': attributes.kind,
      },
      0,
    ];
  },
});
