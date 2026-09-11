import type { ActorContext } from '@dontskb/shared';
import { Controller, Header, HttpCode, Inject, Post, UploadedFiles, UseFilters, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';

import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import {
  ImportFilesRequiredError,
  MAX_IMPORT_INPUT_BYTES,
  type ImportSourceFile,
} from '../../application/workspace-import-parser';
import { WorkspaceImportService } from '../../application/workspace-import-service';
import { createBoundedImportStorage } from './bounded-import-storage';
import { ImportCommitDto, ImportPreviewDto, ImportProblemDetailsDto, ImportUploadDto } from './import.dto';
import { ImportProblemDetailsFilter } from './import-problem-details.filter';

type UploadedImportFile = { originalname: string; mimetype: string; buffer: Buffer };

function normalizeMultipartFilename(filename: string): string {
  if ([...filename].some(character => character.codePointAt(0)! > 0xff)) return filename;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(filename, character => character.charCodeAt(0)),
    );
  } catch {
    return filename;
  }
}

function sourceFiles(files?: readonly UploadedImportFile[]): ImportSourceFile[] {
  if (!files?.length) throw new ImportFilesRequiredError();
  return files.map(file => ({
    filename: normalizeMultipartFilename(file.originalname),
    mimeType: file.mimetype,
    bytes: Uint8Array.from(file.buffer),
  }));
}

const problemDetailsResponse = {
  content: { 'application/problem+json': { schema: { $ref: getSchemaPath(ImportProblemDetailsDto) } } },
};

@ApiTags('imports')
@ApiExtraModels(ImportProblemDetailsDto)
@UseFilters(ImportProblemDetailsFilter)
@Controller('imports')
export class WorkspaceImportController {
  constructor(
    @Inject(WorkspaceImportService) private readonly imports: WorkspaceImportService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(
    FilesInterceptor('files', 100, {
      storage: createBoundedImportStorage(),
      limits: { fileSize: MAX_IMPORT_INPUT_BYTES, files: 100, fields: 0, parts: 101 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ImportUploadDto })
  @ApiOkResponse({ type: ImportPreviewDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiPayloadTooLargeResponse(problemDetailsResponse)
  @ApiUnsupportedMediaTypeResponse(problemDetailsResponse)
  @ApiUnprocessableEntityResponse(problemDetailsResponse)
  preview(@UploadedFiles() files?: UploadedImportFile[]): Promise<ImportPreviewDto> {
    return this.imports.preview(this.actor, sourceFiles(files));
  }

  @Post('workspace')
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(
    FilesInterceptor('files', 100, {
      storage: createBoundedImportStorage(),
      limits: { fileSize: MAX_IMPORT_INPUT_BYTES, files: 100, fields: 0, parts: 101 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ImportUploadDto })
  @ApiCreatedResponse({ type: ImportCommitDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiPayloadTooLargeResponse(problemDetailsResponse)
  @ApiUnsupportedMediaTypeResponse(problemDetailsResponse)
  @ApiUnprocessableEntityResponse(problemDetailsResponse)
  workspace(@UploadedFiles() files?: UploadedImportFile[]): Promise<ImportCommitDto> {
    return this.imports.commit(this.actor, sourceFiles(files));
  }
}
