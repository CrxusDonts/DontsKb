import type { ActorContext } from '@dontskb/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import {
  ApiBody,
  ApiExtraModels,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiParam,
  ApiProduces,
  ApiQuery,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  type ActorContextRequest,
  InjectActorContext,
} from '../../../identity/interfaces/http/actor-context.decorator';
import { AgentConversationService } from '../../application/agent-conversation-service';
import { InvalidAgentRequestError } from '../../application/agent-errors';
import { AgentService } from '../../application/agent-service';
import * as dto from './agent.dto';
import { AgentProblemDetailsFilter } from './agent-problem-details.filter';

const uuid = (value: string) => parse(z.uuid(), value);
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new InvalidAgentRequestError('Invalid Agent request');
  return result.data;
}
const contextSchema = z
  .object({
    kind: z.enum(['document', 'selection', 'draft', 'asset']),
    documentId: z.uuid().optional(),
    assetId: z.uuid().optional(),
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    mimeType: z.string().max(100).optional(),
    size: z.number().int().positive().optional(),
    parseStatus: z.enum(['text', 'image', 'reference']).optional(),
    title: z.string().max(300).optional(),
    text: z.string().max(100000).optional(),
    blockIds: z.array(z.string().max(100)).max(1000).optional(),
    selectionRanges: z
      .array(
        z
          .object({
            blockId: z.string().min(1).max(100),
            from: z.number().int().nonnegative(),
            to: z.number().int().nonnegative(),
            selectedText: z.string().max(100000),
          })
          .strict(),
      )
      .min(1)
      .max(20)
      .optional(),
    baseRevision: z.number().int().positive().optional(),
    content: z.unknown().optional(),
  })
  .strict()
  .refine(c => (c.kind === 'asset' ? Boolean(c.assetId) : Boolean(c.documentId)));
const sendSchema = z
  .object({
    mode: z.enum(['auto', 'ask', 'edit', 'research']).optional(),
    editTargetDocumentId: z.uuid().optional(),
    replyToTaskId: z.uuid().optional(),
    refineProposalId: z.uuid().optional(),
    clientOperationId: z.uuid(),
    text: z.string().trim().min(1).max(16000),
    modelId: z.string().max(200).optional(),
    contexts: z.array(contextSchema).max(12),
  })
  .strict()
  .refine(input => !(input.refineProposalId && input.replyToTaskId));
const decisionSchema = z.object({ digest: z.string().regex(/^[a-f0-9]{64}$/), clientOperationId: z.uuid() }).strict();
@ApiTags('agent')
@ApiExtraModels(dto.AgentEventDto, dto.AgentProblemDetailsDto)
@ApiResponse({
  status: 400,
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(dto.AgentProblemDetailsDto) } } },
})
@ApiResponse({
  status: 401,
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(dto.AgentProblemDetailsDto) } } },
})
@ApiResponse({
  status: 404,
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(dto.AgentProblemDetailsDto) } } },
})
@ApiResponse({
  status: 409,
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(dto.AgentProblemDetailsDto) } } },
})
@UseFilters(AgentProblemDetailsFilter)
@Controller('agent')
export class AgentController {
  constructor(
    @Inject(AgentService) private readonly service: AgentService,
    @Inject(AgentConversationService) private readonly conversations: AgentConversationService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Get('conversations')
  @ApiQuery({ name: 'query', required: false })
  @ApiQuery({ name: 'archived', required: false, type: Boolean })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'group', required: false, enum: ['chat', 'tasks'] })
  @ApiOkResponse({ type: dto.AgentConversationListDto })
  list(
    @Query('query') query = '',
    @Query('archived') archived = 'false',
    @Query('cursor') cursor?: string,
    @Query('group') group?: string,
  ) {
    return this.conversations.list(
      this.actor,
      parse(z.string().max(200), query),
      archived === 'true',
      cursor === undefined ? undefined : uuid(cursor),
      parse(z.enum(['chat', 'tasks']).optional(), group),
    );
  }
  @Post('conversations')
  @ApiBody({ type: dto.CreateAgentConversationDto })
  @ApiOkResponse({ type: dto.AgentConversationDto })
  @HttpCode(200)
  create(@Body() body: dto.CreateAgentConversationDto) {
    const input = parse(
      z
        .object({
          clientOperationId: z.uuid(),
          title: z.string().trim().min(1).max(120).optional(),
          purpose: z.enum(['chat', 'blog_metadata']).optional(),
        })
        .strict(),
      body,
    );
    return this.conversations.create(
      this.actor,
      input.clientOperationId,
      input.title ?? '新对话',
      input.purpose ?? 'chat',
    );
  }
  @Get('conversations/:id')
  @ApiParam({ name: 'id', type: String })
  @ApiOkResponse({ type: dto.AgentSnapshotDto })
  snapshot(@Param('id') id: string) {
    return this.service.snapshot(this.actor, uuid(id));
  }
  @Get('conversations/:id/tasks/:taskId/artifacts/:artifactId')
  @ApiParam({ name: 'id', type: String })
  @ApiParam({ name: 'taskId', type: String })
  @ApiParam({ name: 'artifactId', type: String })
  @ApiQuery({ name: 'revision', required: true, type: Number, minimum: 1 })
  @ApiOkResponse({ type: dto.AgentTaskArtifactContentDto })
  taskArtifact(
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @Param('artifactId') artifactId: string,
    @Query('revision') revision: string,
  ) {
    return this.service.taskArtifact(
      this.actor,
      uuid(id),
      uuid(taskId),
      uuid(artifactId),
      parse(z.coerce.number().int().positive(), revision),
    );
  }
  @Get('conversations/:id/messages')
  @ApiParam({ name: 'id', type: String })
  @ApiQuery({ name: 'before', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiOkResponse({ type: dto.AgentMessageListDto })
  messages(@Param('id') id: string, @Query() query: unknown) {
    const input = parse(
      z
        .object({
          before: z.uuid().optional(),
          limit: z
            .string()
            .regex(/^[1-9][0-9]{0,2}$/)
            .transform(Number)
            .pipe(z.number().max(100))
            .optional(),
        })
        .strict(),
      query,
    );
    return this.conversations.messagePage(this.actor, uuid(id), input.before, input.limit ?? 30);
  }
  @Patch('conversations/:id')
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: dto.UpdateAgentConversationDto })
  @ApiOkResponse({ type: dto.AgentConversationDto })
  update(@Param('id') id: string, @Body() body: dto.UpdateAgentConversationDto) {
    const input = parse(
      z.object({ title: z.string().trim().min(1).max(120).optional(), archived: z.boolean().optional() }).strict(),
      body,
    );
    return this.conversations.update(this.actor, uuid(id), {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
    });
  }
  @Delete('conversations/:id')
  @ApiParam({ name: 'id', type: String })
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(@Param('id') id: string) {
    return this.conversations.remove(this.actor, uuid(id));
  }
  @Post('conversations/:id/messages')
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: dto.SendAgentMessageDto })
  @ApiOkResponse({ type: dto.AgentRunDto })
  @HttpCode(200)
  send(@Param('id') id: string, @Body() body: dto.SendAgentMessageDto, @Req() request: ActorContextRequest) {
    const input = parse(sendSchema, body);
    return this.service.send(this.actor, request.authSessionId!, uuid(id), {
      ...input,
      contexts: input.contexts.map(c => ({ ...c })),
    });
  }
  @Post('runs/:id/cancel')
  @ApiParam({ name: 'id', type: String })
  @ApiOkResponse({ type: dto.AgentSnapshotDto })
  @HttpCode(200)
  cancel(@Param('id') id: string) {
    return this.service.cancel(this.actor, uuid(id));
  }
  @Post('runs/:id/resume')
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: dto.ResumeAgentRunDto })
  @ApiOkResponse({ type: dto.AgentRunDto })
  @HttpCode(200)
  resume(@Param('id') id: string, @Body() body: dto.ResumeAgentRunDto, @Req() request: ActorContextRequest) {
    const input = parse(z.object({ clientOperationId: z.uuid() }).strict(), body);
    return this.service.resume(this.actor, request.authSessionId!, uuid(id), input.clientOperationId);
  }
  @Post('proposals/:id/confirm')
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: dto.AgentDecisionDto })
  @ApiOkResponse({ type: dto.AgentProposalDto })
  @HttpCode(200)
  confirm(@Param('id') id: string, @Body() body: dto.AgentDecisionDto, @Req() request: ActorContextRequest) {
    const input = parse(decisionSchema, body);
    return this.service.decide(
      this.actor,
      request.authSessionId!,
      uuid(id),
      input.digest,
      true,
      input.clientOperationId,
    );
  }
  @Post('proposals/:id/reject')
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: dto.AgentDecisionDto })
  @ApiOkResponse({ type: dto.AgentProposalDto })
  @HttpCode(200)
  reject(@Param('id') id: string, @Body() body: dto.AgentDecisionDto, @Req() request: ActorContextRequest) {
    const input = parse(decisionSchema, body);
    return this.service.decide(
      this.actor,
      request.authSessionId!,
      uuid(id),
      input.digest,
      false,
      input.clientOperationId,
    );
  }
  @Get('conversations/:id/events')
  @ApiParam({ name: 'id', type: String })
  @ApiProduces('text/event-stream')
  @ApiQuery({ name: 'after', required: false, type: Number })
  @ApiOkResponse({ type: dto.AgentEventDto })
  async events(
    @Param('id') rawId: string,
    @Query('after') rawAfter = '0',
    @Req() request: ActorContextRequest,
    @Res() response: Response,
  ) {
    const id = uuid(rawId);
    let after = parse(z.coerce.number().int().min(0), rawAfter);
    await this.conversations.assertExists(this.actor, id);
    response.setHeader('Content-Type', 'text/event-stream');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders();
    let closed = false;
    response.on('close', () => {
      closed = true;
    });
    try {
      while (!closed) {
        if (!(await this.conversations.authorize(this.actor, request.authSessionId!))) break;
        const events = await this.conversations.events(this.actor, id, after);
        for (const event of events) {
          response.write(`id: ${event.sequence}\nevent: agent\ndata: ${JSON.stringify(event)}\n\n`);
          after = event.sequence;
        }
        if (!events.length) response.write(': heartbeat\n\n');
        await new Promise(resolve => setTimeout(resolve, 750));
      }
    } catch {
      /* A reconnect reads the authoritative snapshot and event cursor. */
    } finally {
      response.end();
    }
  }
}
