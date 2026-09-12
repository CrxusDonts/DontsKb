import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, UseFilters } from '@nestjs/common';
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
import { contentCompileInputSchema, DocumentContentService } from '../../application/document-content-service';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { ContentBlockDto, ContentMarkDto, DocumentBlockDto } from './document-changes.dto';
import {
  ContentEditIssueDto,
  DocumentContentCompileDto,
  DocumentContentCompiledDto,
  DocumentContentDto,
  DocumentContentProblemDto,
} from './document-content.dto';
import { documentIdSchema, parseHttpInput } from './document.dto';
import { ProblemDetailsFilter } from './problem-details.filter';

const problem = {
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(DocumentContentProblemDto) } } },
};
@ApiTags('documents')
@ApiExtraModels(
  DocumentContentProblemDto,
  ContentEditIssueDto,
  DocumentContentDto,
  DocumentContentCompiledDto,
  DocumentBlockDto,
  ContentBlockDto,
  ContentMarkDto,
)
@ApiBadRequestResponse(problem)
@ApiNotFoundResponse(problem)
@ApiConflictResponse(problem)
@ApiParam({ name: 'id', type: String, format: 'uuid' })
@UseFilters(ProblemDetailsFilter)
@Controller('documents')
export class DocumentContentController {
  constructor(
    @Inject(DocumentContentService) private readonly content: DocumentContentService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Get(':id/content')
  @ApiQuery({
    name: 'view',
    required: false,
    enum: ['markdown', 'outline', 'blocks'],
    description: 'Rendered view of the content; defaults to markdown.',
  })
  @ApiQuery({
    name: 'blockId',
    required: false,
    type: String,
    description: 'Read one block subtree instead of the whole document.',
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    type: String,
    description: 'Opaque continuation from a previous page; bound to the content it was issued from.',
  })
  @ApiOkResponse({ type: DocumentContentDto })
  async read(@Param('id') id: string, @Query() query: unknown): Promise<DocumentContentDto> {
    const documentId = parseHttpInput(documentIdSchema, id) as DocumentId;
    const input = parseHttpInput(
      z
        .object({
          view: z.enum(['markdown', 'outline', 'blocks']).optional(),
          blockId: z.string().min(1).max(256).optional(),
          cursor: z.string().max(512).optional(),
        })
        .strict(),
      query,
    );
    return this.content.read(this.actor, documentId, input);
  }

  @Post(':id/edits/compile')
  @HttpCode(200)
  @ApiBody({ type: DocumentContentCompileDto })
  @ApiOkResponse({
    type: DocumentContentCompiledDto,
    description: 'Normalized operations against baseRevision. Nothing is written.',
  })
  compile(@Param('id') id: string, @Body() body: unknown): Promise<DocumentContentCompiledDto> {
    const documentId = parseHttpInput(documentIdSchema, id) as DocumentId;
    const input = parseHttpInput(contentCompileInputSchema, body);
    return this.content.compile(this.actor, documentId, input);
  }
}
