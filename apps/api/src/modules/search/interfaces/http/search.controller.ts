import type { ActorContext } from '@dontskb/shared';
import { Controller, Get, Inject, Query, UseFilters } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';

import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { parseHttpInput, ProblemDetailsDto } from '../../../knowledge/interfaces/http/document.dto';
import { ProblemDetailsFilter } from '../../../knowledge/interfaces/http/problem-details.filter';
import { SearchService } from '../../application/search-service';
import type { SearchResult } from '../../domain/search-result';
import {
  searchOpenApiDefaults,
  searchQuerySchema,
  SearchResponseDto,
  type SearchResultDto,
} from './search.dto';

function toHttpSearchResult(result: SearchResult): SearchResultDto {
  return {
    ...result,
    updatedAt: result.updatedAt.toISOString(),
  };
}

const problemDetailsResponse = {
  content: {
    'application/problem+json': {
      schema: { $ref: getSchemaPath(ProblemDetailsDto) },
    },
  },
};

@ApiTags('search')
@ApiExtraModels(ProblemDetailsDto)
@UseFilters(ProblemDetailsFilter)
@Controller('search')
export class SearchController {
  constructor(
    @Inject(SearchService) private readonly searchService: SearchService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Get()
  @ApiQuery({
    name: 'q',
    type: String,
    required: true,
    maxLength: searchOpenApiDefaults.maxQueryCodePoints,
  })
  @ApiQuery({ name: 'cursor', type: String, required: false })
  @ApiQuery({
    name: 'limit',
    type: 'integer',
    required: false,
    minimum: 1,
    maximum: searchOpenApiDefaults.maxLimit,
    default: searchOpenApiDefaults.limit,
  })
  @ApiOkResponse({ type: SearchResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  async search(@Query() rawQuery: unknown): Promise<SearchResponseDto> {
    const query = parseHttpInput(searchQuerySchema, rawQuery);
    const page = await this.searchService.search(this.actor, {
      query: query.q,
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      ...(query.limit === undefined ? {} : { limit: query.limit }),
    });
    return {
      items: page.items.map(toHttpSearchResult),
      nextCursor: page.nextCursor,
    };
  }
}
