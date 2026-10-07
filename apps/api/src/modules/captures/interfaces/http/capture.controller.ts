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
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { z } from 'zod';
import {
  InjectActorContext,
  type ActorContextRequest,
} from '../../../identity/interfaces/http/actor-context.decorator';
import { ProblemDetailsDto } from '../../../knowledge/interfaces/http/document.dto';
import { CaptureDocumentService } from '../../application/capture-document-service';
import {
  CaptureService,
  captureListSchema,
  captureRevisionSchema,
  createCaptureRequestSchema,
  parseCaptureInput,
  updateCaptureRequestSchema,
} from '../../application/capture-service';
import {
  CaptureDetailDto,
  CaptureDocumentLinkDto,
  CaptureDocumentPreviewDto,
  CaptureDocumentReceiptDto,
  CapturePageDto,
  CaptureReceiptDto,
  CaptureRevisionDto,
  CreateCaptureDocumentDto,
  CreateCaptureDto,
  LinkCaptureDocumentsDto,
  PreviewCaptureDocumentDto,
  toHttpCapture,
  UpdateCaptureDto,
} from './capture.dto';
import { CaptureProblemDetailsFilter } from './capture-problem-details.filter';

const problem = { content: { 'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDetailsDto) } } } };
const listQuery = captureListSchema.extend({
  trashed: z
    .enum(['true', 'false'])
    .transform(value => value === 'true')
    .optional(),
  unorganized: z
    .enum(['true', 'false'])
    .transform(value => value === 'true')
    .optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).optional(),
});
@ApiTags('captures')
@ApiExtraModels(ProblemDetailsDto)
@ApiUnauthorizedResponse(problem)
@ApiForbiddenResponse(problem)
@ApiBadRequestResponse(problem)
@UseFilters(CaptureProblemDetailsFilter)
@Controller('captures')
export class CaptureController {
  constructor(
    @Inject(CaptureService) private readonly captures: CaptureService,
    @Inject(CaptureDocumentService) private readonly captureDocuments: CaptureDocumentService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Post()
  @ApiBody({ type: CreateCaptureDto })
  @ApiCreatedResponse({ type: CaptureReceiptDto })
  @ApiOkResponse({ type: CaptureReceiptDto, description: 'Idempotent replay of the persisted creation receipt.' })
  @ApiConflictResponse(problem)
  @ApiNotFoundResponse(problem)
  async create(
    @Body() raw: unknown,
    @Req() request: ActorContextRequest,
    @Res({ passthrough: true }) response: { status(code: number): unknown },
  ): Promise<CaptureReceiptDto> {
    const result = await this.captures.createWithOutcome(
      this.actor,
      parseCaptureInput(createCaptureRequestSchema, raw),
      request.authSessionId,
    );
    response.status(result.created ? 201 : 200);
    return result.receipt;
  }
  @Get()
  @ApiQuery({
    name: 'unorganized',
    type: Boolean,
    required: false,
    description: 'Filter the entire matching collection to captures without active linked pages.',
  })
  @ApiQuery({ name: 'organizationState', enum: ['pending', 'organized', 'archived'], required: false })
  @ApiQuery({ name: 'trashed', type: Boolean, required: false })
  @ApiQuery({ name: 'kind', enum: ['note', 'link', 'quote', 'image'], required: false })
  @ApiQuery({ name: 'source', enum: ['web', 'cli', 'extension'], required: false })
  @ApiQuery({ name: 'query', type: String, required: false })
  @ApiQuery({ name: 'cursor', type: String, required: false })
  @ApiQuery({
    name: 'limit',
    type: Number,
    required: false,
    schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
  })
  @ApiOkResponse({ type: CapturePageDto })
  async list(@Query() raw: unknown): Promise<CapturePageDto> {
    const page = await this.captures.list(this.actor, parseCaptureInput(listQuery, raw));
    return { ...page, items: page.items.map(toHttpCapture) };
  }
  @Get(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ type: CaptureDetailDto })
  @ApiNotFoundResponse(problem)
  async get(@Param('id') id: string): Promise<CaptureDetailDto> {
    return {
      ...toHttpCapture(await this.captures.get(this.actor, id)),
      documentLinks: await this.captureDocuments.links(this.actor, id),
    };
  }
  @Patch(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateCaptureDto })
  @ApiOkResponse({ type: CaptureReceiptDto })
  @ApiNotFoundResponse(problem)
  @ApiConflictResponse(problem)
  async update(@Param('id') id: string, @Body() raw: unknown): Promise<CaptureReceiptDto> {
    return this.captures.update(this.actor, id, parseCaptureInput(updateCaptureRequestSchema, raw));
  }
  @Post(':id/trash')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: CaptureRevisionDto })
  @ApiOkResponse({ type: CaptureReceiptDto })
  @ApiNotFoundResponse(problem)
  @ApiConflictResponse(problem)
  async trash(@Param('id') id: string, @Body() raw: unknown): Promise<CaptureReceiptDto> {
    return this.captures.trash(this.actor, id, parseCaptureInput(captureRevisionSchema, raw).baseRevision);
  }
  @Post(':id/restore')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: CaptureRevisionDto })
  @ApiOkResponse({ type: CaptureReceiptDto })
  @ApiNotFoundResponse(problem)
  @ApiConflictResponse(problem)
  async restore(@Param('id') id: string, @Body() raw: unknown): Promise<CaptureReceiptDto> {
    return this.captures.restore(this.actor, id, parseCaptureInput(captureRevisionSchema, raw).baseRevision);
  }
  @Post(':id/document-links')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: LinkCaptureDocumentsDto })
  @ApiOkResponse({ type: [CaptureDocumentLinkDto] })
  @ApiConflictResponse(problem)
  @ApiNotFoundResponse(problem)
  linkDocuments(@Param('id') id: string, @Body() raw: unknown) {
    return this.captureDocuments.link(this.actor, id, raw);
  }
  @Delete(':id/document-links/:documentId')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiParam({ name: 'documentId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: [CaptureDocumentLinkDto] })
  @ApiConflictResponse(problem)
  @ApiNotFoundResponse(problem)
  unlinkDocument(@Param('id') id: string, @Param('documentId') documentId: string) {
    return this.captureDocuments.unlink(this.actor, id, documentId);
  }
  @Post(':id/document-preview')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: PreviewCaptureDocumentDto })
  @ApiOkResponse({ type: CaptureDocumentPreviewDto })
  @ApiConflictResponse(problem)
  @ApiNotFoundResponse(problem)
  previewDocument(@Param('id') id: string, @Body() raw: unknown) {
    return this.captureDocuments.preview(this.actor, id, raw);
  }
  @Post(':id/create-document')
  @HttpCode(200)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ type: CreateCaptureDocumentDto })
  @ApiOkResponse({ type: CaptureDocumentReceiptDto })
  @ApiConflictResponse(problem)
  @ApiNotFoundResponse(problem)
  createDocument(@Param('id') id: string, @Body() raw: unknown) {
    return this.captureDocuments.create(this.actor, id, raw);
  }
}
