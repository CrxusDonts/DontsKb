import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, UseFilters } from '@nestjs/common';
import {
  ApiBody,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiParam,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { NavigationService } from '../../application/navigation-service';
import { documentIdSchema, parseHttpInput } from './document.dto';
import { ProblemDetailsFilter } from './problem-details.filter';

class NavigationDocumentDto {
  @ApiPropertyOptional({ type: String, maxLength: 512 }) declare previewText?: string;
  @ApiProperty({ type: String, format: 'uuid' }) declare documentId: string;
  @ApiProperty({ type: String }) declare title: string;
  @ApiProperty({ type: String, format: 'date-time' }) declare updatedAt: string;
}
class NavigationResponseDto {
  @ApiProperty({ type: [NavigationDocumentDto] }) declare favorites: NavigationDocumentDto[];
  @ApiProperty({ type: [NavigationDocumentDto] }) declare recent: NavigationDocumentDto[];
}
class FavoriteInputDto {
  @ApiProperty({ type: Boolean }) declare favorite: boolean;
}

@ApiTags('navigation')
@UseFilters(ProblemDetailsFilter)
@Controller()
export class NavigationController {
  constructor(
    @Inject(NavigationService) private readonly navigation: NavigationService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Get('navigation')
  @ApiOkResponse({ type: NavigationResponseDto })
  async list(): Promise<NavigationResponseDto> {
    const result = await this.navigation.list(this.actor);
    const toHttp = (item: (typeof result.recent)[number]) => ({ ...item, updatedAt: item.updatedAt.toISOString() });
    return { favorites: result.favorites.map(toHttp), recent: result.recent.map(toHttp) };
  }
  @Put('documents/:id/favorite')
  @HttpCode(204)
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiBody({ type: FavoriteInputDto })
  @ApiNoContentResponse()
  async favorite(@Param('id') rawId: string, @Body() body: FavoriteInputDto) {
    const id = parseHttpInput(documentIdSchema, rawId) as DocumentId;
    const input = parseHttpInput(z.object({ favorite: z.boolean() }).strict(), body);
    await this.navigation.favorite(this.actor, id, input.favorite);
  }
  @Post('documents/:id/visit')
  @HttpCode(204)
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiNoContentResponse()
  async visit(@Param('id') rawId: string) {
    await this.navigation.visit(this.actor, parseHttpInput(documentIdSchema, rawId) as DocumentId);
  }
}
