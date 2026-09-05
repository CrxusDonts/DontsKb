import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Put, Query, UseFilters } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiExtraModels,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';

import { TagService } from '../../application/tag-service';
import type { Tag } from '../../domain/tag-repository';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { documentIdSchema, parseHttpInput, ProblemDetailsDto } from './document.dto';
import { ProblemDetailsFilter } from './problem-details.filter';
import {
  listWorkspaceTagsQuerySchema,
  ReplaceDocumentTagsDto,
  replaceDocumentTagsInputSchema,
  TagDto,
  TagListResponseDto,
} from './tag.dto';

function toHttpTag(tag: Tag): TagDto {
  return {
    id: tag.id,
    name: tag.name,
    normalizedName: tag.normalizedName,
  };
}

const problemDetailsResponse = {
  content: {
    'application/problem+json': {
      schema: { $ref: getSchemaPath(ProblemDetailsDto) },
    },
  },
};

@ApiTags('tags')
@ApiExtraModels(ProblemDetailsDto)
@UseFilters(ProblemDetailsFilter)
@Controller()
export class TagController {
  constructor(
    @Inject(TagService) private readonly tags: TagService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Get('tags')
  @ApiQuery({ name: 'q', type: String, required: false, description: 'Normalized tag-name prefix.' })
  @ApiOkResponse({ type: TagListResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  async listWorkspaceTags(@Query() rawQuery: unknown): Promise<TagListResponseDto> {
    const query = parseHttpInput(listWorkspaceTagsQuerySchema, rawQuery);
    return {
      items: (await this.tags.listWorkspaceTags(this.actor, query.q)).map(toHttpTag),
    };
  }

  @Get('documents/:id/tags')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ type: TagListResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async listDocumentTags(@Param('id') rawId: string): Promise<TagListResponseDto> {
    const documentId = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    return {
      items: (await this.tags.listDocumentTags(this.actor, documentId)).map(toHttpTag),
    };
  }

  @Put('documents/:id/tags')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: ReplaceDocumentTagsDto })
  @ApiOkResponse({ type: TagListResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async replaceDocumentTags(
    @Param('id') rawId: string,
    @Body() body: ReplaceDocumentTagsDto,
  ): Promise<TagListResponseDto> {
    const documentId = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    const input = parseHttpInput(replaceDocumentTagsInputSchema, body);
    return {
      items: (await this.tags.replaceDocumentTags(this.actor, documentId, input.names)).map(toHttpTag),
    };
  }
}
