import type { ActorContext } from '@dontskb/shared';
import { Controller, Get, Header, Inject, Res, StreamableFile, UseFilters } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, ApiPayloadTooLargeResponse, ApiProduces, ApiTags, ApiUnprocessableEntityResponse, getSchemaPath } from '@nestjs/swagger';
import type { Response } from 'express';

import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { WorkspaceExportService } from '../../application/workspace-export-service';
import { ExportProblemDetailsDto, ExportProblemDetailsFilter } from './export-problem-details.filter';

const problemDetailsResponse = {
  content: {
    'application/problem+json': {
      schema: { $ref: getSchemaPath(ExportProblemDetailsDto) },
    },
  },
};

@ApiTags('exports')
@ApiExtraModels(ExportProblemDetailsDto)
@UseFilters(ExportProblemDetailsFilter)
@Controller('exports')
export class WorkspaceExportController {
  constructor(
    @Inject(WorkspaceExportService) private readonly exports: WorkspaceExportService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Get('workspace')
  @Header('Cache-Control', 'no-store')
  @ApiProduces('application/zip')
  @ApiOkResponse({
    content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } },
    headers: {
      'Cache-Control': { schema: { type: 'string', example: 'no-store' } },
      'Content-Disposition': { schema: { type: 'string', example: 'attachment; filename="dontskb-export-2026-09-07.zip"' } },
    },
  })
  @ApiPayloadTooLargeResponse(problemDetailsResponse)
  @ApiUnprocessableEntityResponse(problemDetailsResponse)
  async workspace(@Res({ passthrough: true }) response: Response): Promise<StreamableFile> {
    const archive = await this.exports.create(this.actor);
    return new StreamableFile(Buffer.from(archive.bytes), {
      type: 'application/zip',
      length: archive.bytes.byteLength,
      disposition: `attachment; filename="${archive.filename}"`,
    });
  }
}
