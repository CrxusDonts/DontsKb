import { Node, mergeAttributes } from '@tiptap/core';
import { z } from 'zod';
import { blockHeightSchema } from './image-presentation';

export const diagramAttributesSchema = z
  .object({
    blockHeight: blockHeightSchema,
    widthPercent: z.number().int().min(20).max(100).optional(),
    alignment: z.enum(['left', 'center', 'right']).optional(),
    blockId: z.string().min(1),
    title: z.string().max(200).default('图表'),
    sourceAssetId: z.string().uuid().nullable(),
    previewAssetId: z.string().uuid().nullable(),
  })
  .strict()
  .refine(
    value => (value.sourceAssetId === null) === (value.previewAssetId === null),
    'Diagram source and preview must be saved together.',
  )
  .refine(
    value => value.sourceAssetId === null || value.sourceAssetId !== value.previewAssetId,
    'Diagram source and preview must be distinct assets.',
  );
export const parseDiagramAttributes = (input: unknown) => diagramAttributesSchema.parse(input);

export const Diagram = Node.create({
  name: 'diagram',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { title: { default: '图表' }, sourceAssetId: { default: null }, previewAssetId: { default: null } };
  },
  // Private asset references are restored only through validated native JSON.
  renderHTML({ HTMLAttributes }) {
    return [
      'figure',
      mergeAttributes(HTMLAttributes, { 'data-diagram': '' }),
      ['figcaption', HTMLAttributes.title ?? '图表'],
    ];
  },
});
