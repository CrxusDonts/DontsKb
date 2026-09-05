import type { ActorContext } from '@dontskb/shared';
import { Controller, Get, Inject, Param, Post, Res, StreamableFile, UploadedFile, UseFilters, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBadRequestResponse, ApiBody, ApiConsumes, ApiCreatedResponse, ApiExtraModels, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiPayloadTooLargeResponse, ApiProduces, ApiTags, ApiUnsupportedMediaTypeResponse, getSchemaPath } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';

import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { AssetService } from '../../application/asset-service';
import { AssetFileRequiredError, InvalidAssetIdError, MAX_ASSET_SIZE_BYTES, type AssetMetadata } from '../../domain/asset';
import { AssetProblemDetailsDto, AssetResponseDto, UploadAssetDto } from './asset.dto';
import { AssetProblemDetailsFilter } from './asset-problem-details.filter';

type UploadedAssetFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

const assetIdSchema = z.uuid();

function parseAssetId(value: string): string {
  const parsed = assetIdSchema.safeParse(value);
  if (!parsed.success) throw new InvalidAssetIdError(value);
  return parsed.data;
}

function toHttpAsset(asset: AssetMetadata): AssetResponseDto {
  return { ...asset, createdAt: asset.createdAt.toISOString() };
}

export function normalizeMultipartFilename(filename: string): string {
  if ([...filename].some((character) => character.codePointAt(0)! > 0xff)) return filename;
  if (!/[\u0080-\u009fÃÂâ]/.test(filename)) return filename;

  try {
    const bytes = Uint8Array.from(filename, (character) => character.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return filename;
  }
}

function contentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\\r\n]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

const problemDetailsResponse = {
  content: {
    'application/problem+json': {
      schema: { $ref: getSchemaPath(AssetProblemDetailsDto) },
    },
  },
};

@ApiTags('assets')
@ApiExtraModels(AssetProblemDetailsDto)
@UseFilters(AssetProblemDetailsFilter)
@Controller('assets')
export class AssetController {
  constructor(
    @Inject(AssetService) private readonly assets: AssetService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: MAX_ASSET_SIZE_BYTES, files: 1, fields: 0 },
  }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadAssetDto })
  @ApiCreatedResponse({ type: AssetResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiPayloadTooLargeResponse(problemDetailsResponse)
  @ApiUnsupportedMediaTypeResponse(problemDetailsResponse)
  async upload(@UploadedFile() file?: UploadedAssetFile): Promise<AssetResponseDto> {
    if (file === undefined) throw new AssetFileRequiredError();
    return toHttpAsset(await this.assets.upload(this.actor, {
      filename: normalizeMultipartFilename(file.originalname),
      mimeType: file.mimetype,
      bytes: file.buffer,
    }));
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ type: AssetResponseDto })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async get(@Param('id') rawId: string): Promise<AssetResponseDto> {
    return toHttpAsset(await this.assets.get(this.actor, parseAssetId(rawId)));
  }

  @Get(':id/content')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({
    content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiBadRequestResponse(problemDetailsResponse)
  @ApiNotFoundResponse(problemDetailsResponse)
  async content(
    @Param('id') rawId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const { asset, bytes } = await this.assets.download(this.actor, parseAssetId(rawId));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(Buffer.from(bytes), {
      type: asset.mimeType,
      length: bytes.byteLength,
      ...(asset.mimeType.startsWith('image/') ? {} : { disposition: contentDisposition(asset.filename) }),
    });
  }
}
