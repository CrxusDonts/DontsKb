import type { ActorContext } from '@dontskb/shared';
import { BadRequestException, Body, Controller, Get, Header, Inject, Patch } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags, type SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { InvalidPreferencesError, PreferencesService } from '../../application/preferences-service';
import { preferencesSchema } from '../../domain/preferences';
const responseSchema: SchemaObject = {
  ...(z.toJSONSchema(preferencesSchema, { target: 'openapi-3.0' }) as SchemaObject),
  required: ['userId', 'theme', 'readingFont', 'readingWidth', 'updatedAt'],
  properties: {
    ...z.toJSONSchema(preferencesSchema, { target: 'openapi-3.0' }).properties,
    userId: { type: 'string', format: 'uuid' },
    updatedAt: { type: 'string', format: 'date-time', nullable: true },
  } as NonNullable<SchemaObject['properties']>,
};
const patchSchema: SchemaObject = {
  ...(z.toJSONSchema(preferencesSchema.partial().extend({ initializeOnly: z.boolean().optional() }).strict(), {
    target: 'openapi-3.0',
  }) as SchemaObject),
  minProperties: 1,
  anyOf: [{ required: ['theme'] }, { required: ['readingFont'] }, { required: ['readingWidth'] }],
};
@ApiTags('settings')
@Controller('settings/preferences')
export class PreferencesController {
  constructor(
    @Inject(PreferencesService) private readonly preferences: PreferencesService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ schema: responseSchema })
  read() {
    return this.preferences.read(this.actor);
  }
  @Patch()
  @Header('Cache-Control', 'no-store')
  @ApiBody({ schema: patchSchema })
  @ApiOkResponse({ schema: responseSchema })
  async update(@Body() input: unknown) {
    try {
      return await this.preferences.update(this.actor, input);
    } catch (error) {
      if (error instanceof InvalidPreferencesError) throw new BadRequestException(error.message);
      throw error;
    }
  }
}
