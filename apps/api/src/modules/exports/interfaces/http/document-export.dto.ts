import type { DocumentId } from '@dontskb/shared';
import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
import { z } from 'zod';

export const documentExportInputSchema = z
  .object({
    documentIds: z
      .array(z.uuid())
      .min(1)
      .max(100)
      .refine(ids => new Set(ids).size === ids.length, 'documentIds must contain unique values.'),
    includeDescendants: z.boolean().default(false),
  })
  .strict();

export type DocumentExportInput = {
  documentIds: readonly DocumentId[];
  includeDescendants: boolean;
};

export function parseDocumentExportInput(value: unknown): DocumentExportInput {
  const parsed = documentExportInputSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException({
      type: 'https://dontskb.local/problems/invalid-request',
      title: 'Invalid request',
      status: 400,
      code: 'INVALID_REQUEST',
      detail: 'The request body is invalid.',
      errors: parsed.error.issues,
    });
  }
  return {
    documentIds: parsed.data.documentIds as DocumentId[],
    includeDescendants: parsed.data.includeDescendants,
  };
}

const closedDocumentExportSchema = { name: 'DocumentExportDto', additionalProperties: false };

@ApiSchema(closedDocumentExportSchema)
export class DocumentExportDto {
  @ApiProperty({ type: [String], format: 'uuid', minItems: 1, maxItems: 100, uniqueItems: true })
  documentIds!: string[];

  @ApiPropertyOptional({ type: Boolean, default: false })
  includeDescendants?: boolean;
}
