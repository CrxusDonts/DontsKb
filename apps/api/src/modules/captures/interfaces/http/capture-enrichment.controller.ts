import type { ActorContext } from '@dontskb/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseFilters } from '@nestjs/common';
import { ApiBody, ApiConflictResponse, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import {
  type ActorContextRequest,
  InjectActorContext,
} from '../../../identity/interfaces/http/actor-context.decorator';
import { CaptureEnrichmentService } from '../../application/capture-enrichment-service';
import { CaptureEnrichmentDto, CaptureEnrichmentRetryDto, CaptureEnrichmentStateDto } from './capture-enrichment.dto';
import { CaptureProblemDetailsFilter } from './capture-problem-details.filter';
@ApiTags('captures')
@UseFilters(CaptureProblemDetailsFilter)
@Controller('captures')
export class CaptureEnrichmentController {
  constructor(
    @Inject(CaptureEnrichmentService) private readonly service: CaptureEnrichmentService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Get(':id/enrichment')
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiOkResponse({ type: CaptureEnrichmentStateDto })
  @ApiNotFoundResponse()
  async get(@Param('id') id: string): Promise<CaptureEnrichmentStateDto> {
    return { enrichment: await this.service.get(this.actor, id) };
  }
  @Post(':id/enrichment/retry')
  @HttpCode(200)
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiBody({ type: CaptureEnrichmentRetryDto })
  @ApiOkResponse({ type: CaptureEnrichmentDto })
  @ApiNotFoundResponse()
  @ApiConflictResponse()
  retry(@Param('id') id: string, @Body() input: unknown, @Req() request: ActorContextRequest) {
    return this.service.retry(this.actor, id, request.authSessionId!, input);
  }
}
