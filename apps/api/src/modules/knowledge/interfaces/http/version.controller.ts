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
  ApiCreatedResponse,
  ApiExtraModels,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';

import { VersionService } from '../../application/version-service';
import type { DocumentVersionMetadata, DocumentVersionSnapshot } from '../../domain/document-version';
import { decodeVersionCursor } from '../../infrastructure/drizzle-document-version-repository';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { DocumentResponseDto, ProblemDetailsDto, documentIdSchema, parseHttpInput } from './document.dto';
import { ProblemDetailsFilter } from './problem-details.filter';
import {
  DocumentVersionCommandDto,
  DocumentVersionListResponseDto,
  DocumentVersionMetadataDto,
  DocumentVersionSnapshotDto,
  parseVersionInput,
  versionCommandSchema,
  versionIdSchema,
  versionListQuerySchema,
} from './version.dto';

function toMetadata(snapshot: DocumentVersionMetadata): DocumentVersionMetadataDto {
  return { ...snapshot, createdAt: snapshot.createdAt.toISOString() };
}

function toVersion(snapshot: DocumentVersionSnapshot): DocumentVersionSnapshotDto {
  const { workspaceId: _workspaceId, ...version } = snapshot;
  return { ...version, createdAt: version.createdAt.toISOString() };
}

const problemDetailsResponse = {
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDetailsDto) } } },
};

@ApiTags('document versions')
@ApiExtraModels(ProblemDetailsDto)
@UseFilters(ProblemDetailsFilter)
@Controller('documents/:id/versions')
export class VersionController {
  constructor(
    @Inject(VersionService) private readonly versions: VersionService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Get()
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiQuery({ name: 'cursor', type: String, required: false })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } })
  @ApiOkResponse({ type: DocumentVersionListResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async list(@Param('id') rawDocumentId: string, @Query() rawQuery: unknown): Promise<DocumentVersionListResponseDto> {
    const documentId = parseHttpInput(documentIdSchema, rawDocumentId) as DocumentId;
    const query = parseVersionInput(versionListQuerySchema, rawQuery);
    const cursor = query.cursor === undefined ? undefined : decodeVersionCursor(query.cursor);
    if (query.cursor !== undefined && cursor === null) {
      throw new BadRequestException({
        type: 'https://dontskb.local/problems/invalid-request',
        title: 'Invalid request',
        status: 400,
        code: 'INVALID_REQUEST',
        detail: 'The version cursor is invalid.',
      });
    }
    const result = await this.versions.list(this.actor, documentId, {
      limit: query.limit,
      ...(cursor === undefined || cursor === null ? {} : { cursor }),
    });
    return { items: result.items.map(toMetadata), nextCursor: result.nextCursor };
  }

  @Get(':versionId')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiParam({ name: 'versionId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: DocumentVersionSnapshotDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async get(
    @Param('id') rawDocumentId: string,
    @Param('versionId') rawVersionId: string,
  ): Promise<DocumentVersionSnapshotDto> {
    const documentId = parseHttpInput(documentIdSchema, rawDocumentId) as DocumentId;
    const versionId = parseVersionInput(versionIdSchema, rawVersionId) as never;
    return toVersion((await this.versions.get(this.actor, documentId, versionId)).snapshot());
  }

  @Post()
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: DocumentVersionCommandDto })
  @ApiCreatedResponse({ type: DocumentVersionMetadataDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiConflictResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async checkpoint(
    @Param('id') rawDocumentId: string,
    @Body() body: DocumentVersionCommandDto,
  ): Promise<DocumentVersionMetadataDto> {
    const documentId = parseHttpInput(documentIdSchema, rawDocumentId) as DocumentId;
    const input = parseVersionInput(versionCommandSchema, body);
    return toMetadata(await this.versions.checkpoint(this.actor, documentId, { ...input, now: new Date() }));
  }

  @Post(':versionId/restore')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiParam({ name: 'versionId', type: String, format: 'uuid' })
  @ApiBody({ type: DocumentVersionCommandDto })
  @ApiOkResponse({ type: DocumentResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiConflictResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async restore(
    @Param('id') rawDocumentId: string,
    @Param('versionId') rawVersionId: string,
    @Body() body: DocumentVersionCommandDto,
  ): Promise<DocumentResponseDto> {
    const documentId = parseHttpInput(documentIdSchema, rawDocumentId) as DocumentId;
    const versionId = parseVersionInput(versionIdSchema, rawVersionId) as never;
    const input = parseVersionInput(versionCommandSchema, body);
    const restored = await this.versions.restore(this.actor, documentId, versionId, { ...input, now: new Date() });
    return { ...restored, createdAt: restored.createdAt.toISOString(), updatedAt: restored.updatedAt.toISOString() };
  }
}
