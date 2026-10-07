import type { ActorContext } from '@dontskb/shared';
import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Query,
  UseFilters,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiServiceUnavailableResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';

import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { ProblemDetailsDto, parseHttpInput } from '../../../knowledge/interfaces/http/document.dto';
import { ProblemDetailsFilter } from '../../../knowledge/interfaces/http/problem-details.filter';
import { CaptureSourceHostnameUpgradeRequiredError } from '../../application/search-port';
import { InvalidSearchRequestError, SearchService } from '../../application/search-service';
import type { SearchResult } from '../../domain/search-result';
import {
  type CaptureSearchResultDto,
  SearchResponseDto,
  type SearchResultDto,
  searchOpenApiDefaults,
  searchQuerySchema,
} from './search.dto';

function toHttpSearchResult(result: SearchResult): SearchResultDto | CaptureSearchResultDto {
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
  @ApiQuery({
    name: 'scope',
    type: String,
    enum: ['documents', 'captures', 'all'],
    required: false,
    description: 'Defaults to documents for existing clients. Page tag/subtree filters exclude captures.',
  })
  @ApiQuery({ name: 'tag', type: String, required: false, maxLength: 100 })
  @ApiQuery({ name: 'rootDocumentId', type: String, format: 'uuid', required: false })
  @ApiQuery({ name: 'updatedAfter', type: String, format: 'date-time', required: false })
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
  @ApiServiceUnavailableResponse({
    description: 'Capture source hostname upgrade has not been verified. Retry after db:migrate completes.',
  })
  async search(@Query() rawQuery: unknown): Promise<SearchResponseDto> {
    const query = parseHttpInput(searchQuerySchema, rawQuery);
    const page = await this.searchService
      .search(this.actor, {
        query: query.q,
        ...(query.scope === undefined ? {} : { scope: query.scope }),
        ...(query.tag === undefined ? {} : { tag: query.tag }),
        ...(query.rootDocumentId === undefined ? {} : { rootDocumentId: query.rootDocumentId }),
        ...(query.updatedAfter === undefined ? {} : { updatedAfter: query.updatedAfter }),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        ...(query.limit === undefined ? {} : { limit: query.limit }),
      })
      .catch((error: unknown) => {
        if (error instanceof CaptureSourceHostnameUpgradeRequiredError)
          throw new ServiceUnavailableException(
            'Search is unavailable until capture source hostname upgrade is verified.',
          );
        if (error instanceof InvalidSearchRequestError) throw new BadRequestException(error.message);
        throw error;
      });
    return {
      items: page.items.map(toHttpSearchResult),
      nextCursor: page.nextCursor,
    };
  }
}
