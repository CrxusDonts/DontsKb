import { z } from 'zod';
import type { EditorBlock } from './content-schema';
const attributes = z.record(z.string(), z.unknown());
export const contentNodeShapeSchema: z.ZodType<EditorBlock> = z.lazy(() =>
  z
    .object({
      type: z.string(),
      attrs: attributes.optional(),
      content: z.array(contentNodeShapeSchema).optional(),
      text: z.string().optional(),
      marks: z.array(z.object({ type: z.string(), attrs: attributes.optional() }).strict()).optional(),
    })
    .strict()
    .transform(
      (node): EditorBlock => ({
        type: node.type,
        ...(node.attrs === undefined ? {} : { attrs: node.attrs }),
        ...(node.content === undefined ? {} : { content: node.content }),
        ...(node.text === undefined ? {} : { text: node.text }),
        ...(node.marks === undefined
          ? {}
          : {
              marks: node.marks.map(mark => ({
                type: mark.type,
                ...(mark.attrs === undefined ? {} : { attrs: mark.attrs }),
              })),
            }),
      }),
    ),
);
