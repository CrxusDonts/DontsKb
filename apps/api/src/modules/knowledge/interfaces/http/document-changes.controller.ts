import type { ActorContext, DocumentId } from '@dontskb/shared';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseFilters,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiExtraModels,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { z } from 'zod';
import { DocumentChangesService, documentChangeRequestSchema } from '../../application/document-changes-service';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import {
  ContentBlockDto,
  ContentMarkDto,
  DocumentBlocksResponseDto,
  DocumentChangeDto,
  DocumentChangeResponseDto,
  DocumentChangesProblemDto,
} from './document-changes.dto';
import { DocumentChangesFilter } from './document-changes.filter';
import { documentIdSchema, parseHttpInput } from './document.dto';
import { ProblemDetailsFilter } from './problem-details.filter';

const problem = {
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(DocumentChangesProblemDto) } } },
};
@ApiTags('documents')
@ApiExtraModels(DocumentChangesProblemDto, ContentBlockDto, ContentMarkDto)
@ApiBadRequestResponse(problem)
@ApiNotFoundResponse(problem)
@ApiConflictResponse(problem)
@ApiParam({ name: 'id', type: String, format: 'uuid' })
@UseFilters(ProblemDetailsFilter, DocumentChangesFilter)
@Controller('documents')
export class DocumentChangesController {
  constructor(
    @Inject(DocumentChangesService) private readonly service: DocumentChangesService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Get(':id/blocks')
  @ApiQuery({
    name: 'blockId',
    required: false,
    type: String,
    description: 'Return one block subtree with its parent. Without this parameter returns root block subtrees.',
  })
  @ApiOkResponse({ type: DocumentBlocksResponseDto })
  blocks(@Param('id') id: string, @Query() query: unknown): Promise<DocumentBlocksResponseDto> {
    const input = parseHttpInput(z.object({ blockId: z.string().min(1).optional() }).strict(), query);
    return this.service.blocks(this.actor, parseHttpInput(documentIdSchema, id) as DocumentId, input.blockId);
  }

  @Post(':id/changes/preview')
  @HttpCode(200)
  @ApiBody({ type: DocumentChangeDto })
  @ApiOkResponse({ type: DocumentChangeResponseDto })
  preview(@Param('id') id: string, @Body() body: DocumentChangeDto) {
    return this.change(id, body, true);
  }

  @Post(':id/changes')
  @HttpCode(200)
  @ApiBody({ type: DocumentChangeDto })
  @ApiOkResponse({ type: DocumentChangeResponseDto })
  apply(@Param('id') id: string, @Body() body: DocumentChangeDto) {
    return this.change(id, body, false);
  }

  private async change(id: string, body: DocumentChangeDto, preview: boolean): Promise<DocumentChangeResponseDto> {
    const documentId = parseHttpInput(documentIdSchema, id) as DocumentId;
    const parsed = documentChangeRequestSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues.find(item => item.path[0] === 'operations' && typeof item.path[1] === 'number');
      throw new BadRequestException({
        type: 'https://dontskb.local/problems/invalid-request',
        title: 'Invalid request',
        status: 400,
        code: 'INVALID_REQUEST',
        detail: 'The changes request is invalid.',
        errors: parsed.error.issues,
        ...(issue === undefined ? {} : { operationIndex: issue.path[1] }),
      });
    }
    const result = await this.service.change(this.actor, documentId, parsed.data, preview, new Date());
    const { trashBatchId: _batch, trashedAt: _trashed, ...document } = result.document;
    return {
      ...result,
      document: {
        ...document,
        createdAt: document.createdAt.toISOString(),
        updatedAt: document.updatedAt.toISOString(),
      },
    };
  }
}
