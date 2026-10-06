import type { ActorContext } from '@dontskb/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseFilters } from '@nestjs/common';
import { ApiBody, ApiConflictResponse, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  InjectActorContext,
  type ActorContextRequest,
} from '../../../identity/interfaces/http/actor-context.decorator';
import { AgentProblemDetailsFilter } from '../../../agent/interfaces/http/agent-problem-details.filter';
import { CaptureWorkflowService } from '../../application/capture-workflow-service';
import { CaptureSuggestionService } from '../../application/capture-suggestion-service';
import { parseCaptureInput } from '../../application/capture-service';
import { CaptureProblemDetailsFilter } from './capture-problem-details.filter';
import * as dto from './capture-workflow.dto';
const suggestionRequest = z.object({ clientOperationId: z.uuid() }).strict();
@ApiTags('captures')
@UseFilters(CaptureProblemDetailsFilter, AgentProblemDetailsFilter)
@Controller('captures')
export class CaptureWorkflowController {
  constructor(
    @Inject(CaptureWorkflowService) private readonly workflow: CaptureWorkflowService,
    @Inject(CaptureSuggestionService) private readonly suggestions: CaptureSuggestionService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Post('batch')
  @HttpCode(200)
  @ApiBody({ type: dto.CaptureBatchDto })
  @ApiOkResponse({ type: dto.CaptureBatchReceiptDto })
  @ApiConflictResponse()
  batch(@Body() body: unknown) {
    return this.workflow.batch(this.actor, body);
  }
  @Post('merge-preview')
  @HttpCode(200)
  @ApiBody({ type: dto.CaptureMergeDto })
  @ApiOkResponse({ type: dto.CaptureMergePreviewDto })
  @ApiConflictResponse()
  preview(@Body() body: unknown) {
    return this.workflow.preview(this.actor, body);
  }
  @Post('merge-confirm')
  @HttpCode(200)
  @ApiBody({ type: dto.CaptureMergeCommitDto })
  @ApiOkResponse({ type: dto.CaptureMergeReceiptDto })
  @ApiConflictResponse()
  confirm(@Body() body: unknown) {
    return this.workflow.commit(this.actor, body);
  }
  @Post('organization-suggestions')
  @HttpCode(200)
  @ApiBody({ type: dto.CaptureSuggestionRequestDto })
  @ApiOkResponse({ type: dto.CaptureSuggestionDto })
  suggest(@Body() body: unknown, @Req() request: ActorContextRequest) {
    return this.suggestions.start(
      this.actor,
      request.authSessionId!,
      parseCaptureInput(suggestionRequest, body).clientOperationId,
    );
  }
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @Get('organization-suggestions/:id')
  @ApiOkResponse({ type: dto.CaptureSuggestionDto })
  suggestion(@Param('id') id: string) {
    return this.suggestions.get(this.actor, parseCaptureInput(z.uuid(), id));
  }
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @Post('organization-suggestions/:id/adopt')
  @HttpCode(200)
  @ApiOkResponse({ type: dto.CaptureMergePreviewDto })
  adopt(@Param('id') id: string) {
    return this.suggestions.adopt(this.actor, parseCaptureInput(z.uuid(), id));
  }
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @Post('organization-suggestions/:id/cancel')
  @HttpCode(200)
  @ApiOkResponse({ type: dto.CaptureSuggestionDto })
  cancel(@Param('id') id: string) {
    return this.suggestions.cancel(this.actor, parseCaptureInput(z.uuid(), id));
  }
}
