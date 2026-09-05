import { randomUUID } from 'node:crypto';

import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, UseFilters } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBody, ApiConflictResponse, ApiCreatedResponse, ApiExtraModels, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiTags, getSchemaPath } from '@nestjs/swagger';

import { BacklinkService } from '../../application/backlink-service';
import { DocumentService } from '../../application/document-service';
import type { DocumentSnapshot } from '../../domain/document';
import type { DocumentTreeItem } from '../../domain/document-tree';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { BacklinkResponseDto, CreateDocumentDto, DocumentResponseDto, DocumentTreeItemDto, DocumentTreeResponseDto, MoveDocumentDto, parseHttpInput, ProblemDetailsDto, UpdateDocumentDto, createDocumentInputSchema, documentIdSchema, moveDocumentInputSchema, updateDocumentInputSchema } from './document.dto';
import { ProblemDetailsFilter } from './problem-details.filter';

function toHttpDocument(snapshot: DocumentSnapshot): DocumentResponseDto {
  return {
    ...snapshot,
    createdAt: snapshot.createdAt.toISOString(),
    updatedAt: snapshot.updatedAt.toISOString(),
  };
}

function toHttpTreeItem(item: DocumentTreeItem): DocumentTreeItemDto {
  return {
    ...item,
    updatedAt: item.updatedAt.toISOString(),
  };
}

const problemDetailsResponse = {
  content: {
    'application/problem+json': {
      schema: { $ref: getSchemaPath(ProblemDetailsDto) },
    },
  },
};

@ApiTags('documents')
@ApiExtraModels(ProblemDetailsDto)
@UseFilters(ProblemDetailsFilter)
@Controller('documents')
export class DocumentController {
  constructor(
    @Inject(DocumentService) private readonly documents: DocumentService,
    @Inject(BacklinkService) private readonly backlinks: BacklinkService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Post()
  @ApiBody({ type: CreateDocumentDto })
  @ApiCreatedResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async create(@Body() body: CreateDocumentDto): Promise<DocumentResponseDto> {
    const input = parseHttpInput(createDocumentInputSchema, body);
    return toHttpDocument(await this.documents.create(this.actor, {
      id: randomUUID() as DocumentId,
      title: input.title,
      content: 'content' in input ? input.content : createEmptyDocument(randomUUID()),
      ...('contentSchemaVersion' in input ? { contentSchemaVersion: input.contentSchemaVersion } : {}),
      ...(input.parentId === undefined ? {} : { parentId: input.parentId as DocumentId | null }),
      now: new Date(),
    }));
  }

  @Get('tree')
  @ApiOkResponse({ type: DocumentTreeResponseDto })
  async listTree(): Promise<DocumentTreeResponseDto> {
    return { items: (await this.documents.listTree(this.actor)).map(toHttpTreeItem) };
  }

  @Post(':id/move')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: MoveDocumentDto })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiConflictResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async move(@Param('id') rawId: string, @Body() body: MoveDocumentDto): Promise<DocumentResponseDto> {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    const input = parseHttpInput(moveDocumentInputSchema, body);
    return toHttpDocument(await this.documents.move(this.actor, id, {
      baseRevision: input.baseRevision,
      targetParentId: input.targetParentId as DocumentId | null,
      beforeDocumentId: input.beforeDocumentId as DocumentId | null,
      now: new Date(),
    }));
  }

  @Get(':id/backlinks')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ type: BacklinkResponseDto })
  @ApiNotFoundResponse(problemDetailsResponse)
  @ApiBadRequestResponse(problemDetailsResponse)
  async listBacklinks(@Param('id') rawId: string): Promise<BacklinkResponseDto> {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    return { items: [...await this.backlinks.list(this.actor, id)] };
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiNotFoundResponse(problemDetailsResponse)
  @ApiBadRequestResponse(problemDetailsResponse)
  async get(@Param('id') rawId: string): Promise<DocumentResponseDto> {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    return toHttpDocument(await this.documents.get(this.actor, id));
  }

  @Patch(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateDocumentDto })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiConflictResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async update(@Param('id') rawId: string, @Body() body: UpdateDocumentDto): Promise<DocumentResponseDto> {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    const input = parseHttpInput(updateDocumentInputSchema, body);
    return toHttpDocument(await this.documents.update(this.actor, id, {
      now: new Date(),
      baseRevision: input.baseRevision,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...('content' in input ? { content: input.content } : {}),
      ...('contentSchemaVersion' in input ? { contentSchemaVersion: input.contentSchemaVersion } : {}),
    }));
  }
}
