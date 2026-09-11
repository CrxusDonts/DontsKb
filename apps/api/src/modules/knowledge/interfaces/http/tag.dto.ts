import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import { z } from 'zod';

import { maxDocumentTags, maxTagNameCodePoints } from '../../application/tag-service';

const tagNameSchema = z.string().superRefine((value, context) => {
  const name = value.trim();
  if (name.length === 0 || [...name].length > maxTagNameCodePoints) {
    context.addIssue({
      code: 'custom',
      message: `Tag names must contain between 1 and ${maxTagNameCodePoints} Unicode code points.`,
    });
  }
});

export const listWorkspaceTagsQuerySchema = z
  .object({
    q: z
      .string()
      .superRefine((value, context) => {
        if ([...value.trim()].length > maxTagNameCodePoints) {
          context.addIssue({
            code: 'custom',
            message: `Tag prefixes may contain at most ${maxTagNameCodePoints} Unicode code points.`,
          });
        }
      })
      .optional(),
  })
  .strict();

export const replaceDocumentTagsInputSchema = z
  .object({
    names: z.array(tagNameSchema).superRefine((names, context) => {
      const normalizedNames = new Set(names.map(name => name.trim().normalize('NFKC').toLocaleLowerCase()));
      if (normalizedNames.size > maxDocumentTags) {
        context.addIssue({
          code: 'custom',
          message: `A document can have at most ${maxDocumentTags} tags.`,
        });
      }
    }),
  })
  .strict();

const closedReplaceDocumentTagsSchema = {
  name: 'ReplaceDocumentTagsDto',
  additionalProperties: false,
};

@ApiSchema(closedReplaceDocumentTagsSchema)
export class ReplaceDocumentTagsDto {
  @ApiProperty({
    type: 'array',
    items: { type: 'string', maxLength: 64 },
    description: 'Tag display names; at most 20 names after normalized duplicates are removed.',
  })
  names!: string[];
}

export class TagDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, maxLength: 64 })
  name!: string;

  @ApiProperty({ type: String })
  normalizedName!: string;
}

export class TagListResponseDto {
  @ApiProperty({ type: [TagDto] })
  items!: TagDto[];
}
