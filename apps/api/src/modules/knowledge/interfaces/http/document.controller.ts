import { randomUUID } from 'node:crypto';

import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Body, Controller, Get, Inject, Param, Patch, Post, UseFilters } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBody, ApiConflictResponse, ApiCreatedResponse, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';

import { DocumentService } from '../../application/document-service';
import type { DocumentSnapshot } from '../../domain/document';
import { ACTOR_CONTEXT } from '../../knowledge.tokens';
import { CreateDocumentDto, DocumentResponseDto, parseHttpInput, ProblemDetailsDto, UpdateDocumentDto, createDocumentInputSchema, updateDocumentInputSchema } from './document.dto';
import { ProblemDetailsFilter } from './problem-details.filter';

function toHttpDocument(snapshot: DocumentSnapshot): DocumentResponseDto {
  return {
    ...snapshot,
    createdAt: snapshot.createdAt.toISOString(),
    updatedAt: snapshot.updatedAt.toISOString(),
  };
}

@ApiTags('documents')
@UseFilters(ProblemDetailsFilter)
@Controller('documents')
export class DocumentController {
  constructor(
    @Inject(DocumentService) private readonly documents: DocumentService,
    @Inject(ACTOR_CONTEXT) private readonly actor: ActorContext,
  ) {}

  @Post()
  @ApiBody({ type: CreateDocumentDto })
  @ApiCreatedResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse({ type: ProblemDetailsDto })
  async create(@Body() body: CreateDocumentDto): Promise<DocumentResponseDto> {
    const input = parseHttpInput(createDocumentInputSchema, body);
    return toHttpDocument(await this.documents.create(this.actor, {
      id: randomUUID() as DocumentId,
      title: input.title,
      content: input.content ?? createEmptyDocument(randomUUID()),
      now: new Date(),
    }));
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async get(@Param('id') id: string): Promise<DocumentResponseDto> {
    return toHttpDocument(await this.documents.get(this.actor, id as DocumentId));
  }

  @Patch(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateDocumentDto })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async update(@Param('id') id: string, @Body() body: UpdateDocumentDto): Promise<DocumentResponseDto> {
    const input = parseHttpInput(updateDocumentInputSchema, body);
    return toHttpDocument(await this.documents.update(this.actor, id as DocumentId, {
      now: new Date(),
      baseRevision: input.baseRevision,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.content === undefined ? {} : { content: input.content }),
    }));
  }
}
