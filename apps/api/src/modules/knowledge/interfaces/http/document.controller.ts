import { randomUUID } from 'node:crypto';

import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, UseFilters } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';

import { BacklinkService } from '../../application/backlink-service';
import { DocumentService } from '../../application/document-service';
import type { DocumentSnapshot } from '../../domain/document';
import type { DocumentTreeItem } from '../../domain/document-tree';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import {
  BacklinkResponseDto,
  CreateDocumentDto,
  DocumentLifecycleDto,
  DocumentResponseDto,
  DocumentTreeItemDto,
  DocumentTreeResponseDto,
  MoveDocumentDto,
  parseHttpInput,
  ProblemDetailsDto,
  TrashedDocumentTreeItemDto,
  UpdateDocumentDto,
  createDocumentInputSchema,
  documentIdSchema,
  documentLifecycleInputSchema,
  moveDocumentInputSchema,
  updateDocumentInputSchema,
} from './document.dto';
import { DocumentChangesFilter } from './document-changes.filter';
import { ProblemDetailsFilter } from './problem-details.filter';

function toHttpDocument(snapshot: DocumentSnapshot): DocumentResponseDto {
  const { trashBatchId: _trashBatchId, trashedAt: _trashedAt, ...document } = snapshot;
  return {
    ...document,
    createdAt: snapshot.createdAt.toISOString(),
    updatedAt: snapshot.updatedAt.toISOString(),
  };
}

function toHttpTrashItem(item: Awaited<ReturnType<DocumentService['listTrash']>>[number]): TrashedDocumentTreeItemDto {
  return { ...item, trashedAt: item.trashedAt.toISOString(), updatedAt: item.updatedAt.toISOString() };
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
  @UseFilters(DocumentChangesFilter)
  @ApiBody({ type: CreateDocumentDto })
  @ApiCreatedResponse({ type: DocumentResponseDto })
  @ApiConflictResponse(problemDetailsResponse)
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async create(@Body() body: CreateDocumentDto): Promise<DocumentResponseDto> {
    const input = parseHttpInput(createDocumentInputSchema, body);
    return toHttpDocument(
      await this.documents.create(this.actor, {
        id: randomUUID() as DocumentId,
        title: input.title,
        content: 'content' in input ? input.content : createEmptyDocument(input.operationId ?? randomUUID()),
        ...(input.operationId === undefined ? {} : { operationId: input.operationId }),
        ...('contentSchemaVersion' in input ? { contentSchemaVersion: input.contentSchemaVersion } : {}),
        ...(input.parentId === undefined ? {} : { parentId: input.parentId as DocumentId | null }),
        now: new Date(),
      }),
    );
  }

  @Get('tree')
  @ApiOkResponse({ type: DocumentTreeResponseDto })
  async listTree(): Promise<DocumentTreeResponseDto> {
    return { items: (await this.documents.listTree(this.actor)).map(toHttpTreeItem) };
  }

  @Get('trash')
  @ApiOkResponse({ type: [TrashedDocumentTreeItemDto] })
  async listTrash(): Promise<TrashedDocumentTreeItemDto[]> {
    return (await this.documents.listTrash(this.actor)).map(toHttpTrashItem);
  }

  @Post(':id/trash')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: DocumentLifecycleDto })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiConflictResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async trash(@Param('id') rawId: string, @Body() body: DocumentLifecycleDto): Promise<DocumentResponseDto> {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    const input = parseHttpInput(documentLifecycleInputSchema, body);
    return toHttpDocument(await this.documents.trash(this.actor, id, { ...input, now: new Date() }));
  }

  @Post(':id/restore')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: DocumentLifecycleDto })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiConflictResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async restoreFromTrash(@Param('id') rawId: string, @Body() body: DocumentLifecycleDto): Promise<DocumentResponseDto> {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    const input = parseHttpInput(documentLifecycleInputSchema, body);
    return toHttpDocument(await this.documents.restoreFromTrash(this.actor, id, { ...input, now: new Date() }));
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
    return toHttpDocument(
      await this.documents.move(this.actor, id, {
        baseRevision: input.baseRevision,
        targetParentId: input.targetParentId as DocumentId | null,
        beforeDocumentId: input.beforeDocumentId as DocumentId | null,
        now: new Date(),
      }),
    );
  }

  @Get(':id/backlinks')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ type: BacklinkResponseDto })
  @ApiNotFoundResponse(problemDetailsResponse)
  @ApiBadRequestResponse(problemDetailsResponse)
  async listBacklinks(@Param('id') rawId: string): Promise<BacklinkResponseDto> {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    return { items: [...(await this.backlinks.list(this.actor, id))] };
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
    return toHttpDocument(
      await this.documents.update(this.actor, id, {
        now: new Date(),
        baseRevision: input.baseRevision,
        ...(input.title === undefined ? {} : { title: input.title }),
        ...('content' in input ? { content: input.content } : {}),
        ...('contentSchemaVersion' in input ? { contentSchemaVersion: input.contentSchemaVersion } : {}),
      }),
    );
  }
}
