import type { ActorContext } from '@dontskb/shared';
import { BadRequestException, Body, Controller, Get, Inject, Put, Param, Post, HttpCode } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags, ApiOperation, ApiParam } from '@nestjs/swagger';
import { z } from 'zod';
import type { SchemaObject } from '@nestjs/swagger';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { SettingsProbeService } from '../../application/settings-probe-service';
import { InvalidSettingsError, SettingsService } from '../../application/settings-service';
import { settingsSchema } from '../../domain/settings';

const inputSchema = z.toJSONSchema(settingsSchema, { target: 'openapi-3.0', unrepresentable: 'any' }) as SchemaObject;
const responseSchema = structuredClone(inputSchema);
// Public response never exposes secret properties, even in its OpenAPI schema.
function redactSchema(schema: SchemaObject) {
  if (schema.properties)
    for (const [key, child] of Object.entries(schema.properties)) {
      if (['apiKey', 'publicKey', 'secretKey'].includes(key)) {
        delete schema.properties[key];
        schema.properties[`${key}Configured`] = { type: 'boolean' };
        schema.required = [...(schema.required ?? []), `${key}Configured`];
      } else if (!('$ref' in child)) redactSchema(child);
    }
  if (schema.items && !('$ref' in schema.items)) redactSchema(schema.items);
}
redactSchema(responseSchema);
responseSchema.properties = {
  ...responseSchema.properties,
  encryptionAvailable: { type: 'boolean' },
  updatedAt: { type: 'string', format: 'date-time', nullable: true },
};
responseSchema.required = [...(responseSchema.required ?? []), 'encryptionAvailable', 'updatedAt'];
@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SettingsProbeService) private readonly probes: SettingsProbeService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Get()
  @ApiOkResponse({ schema: responseSchema })
  read() {
    return this.settings.read(this.actor);
  }
  @Put()
  @ApiBody({ schema: inputSchema })
  @ApiOkResponse({ schema: responseSchema })
  async update(@Body() input: unknown) {
    try {
      return await this.settings.update(this.actor, input);
    } catch (error) {
      if (error instanceof InvalidSettingsError) throw new BadRequestException(error.message);
      throw error;
    }
  }
  private async probe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof InvalidSettingsError) throw new BadRequestException(error.message);
      throw error;
    }
  }
  @Get('connections/:connectionId/models')
  @ApiParam({ name: 'connectionId', type: String })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['models', 'compatibilityVerified'],
      properties: {
        models: { type: 'array', items: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
        compatibilityVerified: { type: 'boolean', enum: [false] },
      },
    },
  })
  catalog(@Param('connectionId') id: string) {
    return this.probe(() => this.probes.catalog(this.actor, id));
  }
  @Post('connections/:connectionId/test')
  @HttpCode(200)
  @ApiParam({ name: 'connectionId', type: String })
  @ApiOperation({
    summary: 'Explicitly test Responses streaming text and tool calls (two potentially billed requests)',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['modelId'],
      properties: { modelId: { type: 'string' } },
      additionalProperties: false,
    },
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['streamingText', 'toolCalling', 'checkedAt'],
      properties: {
        streamingText: { type: 'boolean' },
        toolCalling: { type: 'boolean' },
        checkedAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  testModel(@Param('connectionId') id: string, @Body() input: unknown) {
    const body = z
      .object({ modelId: z.string().min(1).max(200) })
      .strict()
      .safeParse(input);
    if (!body.success) throw new BadRequestException('A configured model ID is required');
    return this.probe(() => this.probes.testModel(this.actor, id, body.data.modelId));
  }
  @Post('langfuse/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Export a diagnostic trace without knowledge-base content' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['accepted', 'checkedAt'],
      properties: {
        accepted: {
          type: 'boolean',
          description: 'Submitted locally to the best-effort exporter; does not confirm cloud visibility',
        },
        traceId: { type: 'string' },
        checkedAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  testLangfuse() {
    return this.probe(() => this.probes.testLangfuse(this.actor));
  }
}
