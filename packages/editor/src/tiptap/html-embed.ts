import { Node } from '@tiptap/core';
import { z } from 'zod';
import { blockHeightSchema } from './image-presentation';

/** 旧文档可以省略说明，编辑器统一读取为 null。 */
export const htmlEmbedAttributesSchema = z
  .object({
    blockHeight: blockHeightSchema,
    blockId: z.string().refine(value => value.trim().length > 0, 'blockId must not be blank'),
    assetId: z.uuid(),
    filename: z.string().refine(value => value.trim().length > 0, 'filename must not be blank'),
    mimeType: z.literal('text/html'),
    size: z
      .number()
      .int()
      .nonnegative()
      .max(5 * 1024 * 1024),
    title: z
      .string()
      .min(1)
      .max(200)
      .refine(value => value.trim().length > 0, 'title must not be blank'),
    caption: z.string().max(2000).nullable().default(null),
    height: z.number().int().min(280).max(960),
    externalResources: z.boolean(),
    widthPercent: z.number().int().min(20).max(100).optional(),
    alignment: z.enum(['left', 'center', 'right']).optional(),
  })
  .strict();

export type HtmlEmbedAttributes = z.infer<typeof htmlEmbedAttributesSchema>;

export function parseHtmlEmbedAttributes(value: unknown): HtmlEmbedAttributes {
  return htmlEmbedAttributesSchema.parse(value);
}

export const HtmlEmbed = Node.create({
  name: 'htmlEmbed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      assetId: { default: null },
      filename: { default: null },
      mimeType: { default: 'text/html' },
      size: { default: null },
      title: { default: null },
      caption: { default: null },
      height: { default: 420 },
      externalResources: { default: true },
    };
  },

  // 私有 HTML 只能从校验过的原生 JSON 恢复；解析 HTML 时不能把粘贴内容变成可执行资源节点。
  renderHTML({ node }) {
    const { blockId, title, caption, filename } = parseHtmlEmbedAttributes(node.attrs);
    return [
      'figure',
      { 'data-html-embed': '', 'data-blockid': blockId },
      ['figcaption', {}, title],
      ['p', {}, caption ? `${caption}\n${filename}` : filename],
    ];
  },
});
