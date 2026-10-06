import type { ActorContext } from '@dontskb/shared';
import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Put, UseFilters } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { InjectActorContext } from '../../../identity/interfaces/http/actor-context.decorator';
import { PublishingService } from '../../application/publishing-service';
import {
  BlogPostDraftDto,
  BlogPostRecordDto,
  BlogPrepareDto,
  BlogPreviewDto,
  BlogPublicationDto,
  BlogReceiptDto,
  BlogRevisionDto,
  BlogSaveSiteDto,
  BlogSiteConfigDto,
  BlogSiteRecordDto,
  BlogSourceDto,
  BlogTagChangeDto,
  BlogWithdrawalDto,
  toPreviewDto,
} from './blog.dto';
import { BlogProblemFilter } from './blog.filter';
@ApiTags('blog-management')
@ApiUnauthorizedResponse()
@UseFilters(BlogProblemFilter)
@Controller('blog')
export class BlogController {
  constructor(
    @Inject(PublishingService) private readonly service: PublishingService,
    @InjectActorContext() private readonly actor: ActorContext,
  ) {}
  @Get('site')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogSiteConfigDto })
  site(): Promise<BlogSiteConfigDto> {
    return this.service.site(this.actor);
  }
  @Put('site')
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: BlogSaveSiteDto })
  @ApiOkResponse({ type: BlogSiteRecordDto })
  saveSite(@Body() raw: unknown): Promise<BlogSiteRecordDto> {
    return this.service.saveSiteDraft(this.actor, raw);
  }
  @Get('posts')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogPostRecordDto, isArray: true })
  posts(): Promise<BlogPostRecordDto[]> {
    return this.service.port.managementPosts(this.actor.workspaceId);
  }
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @Get('sources/:id')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogSourceDto })
  source(@Param('id') id: string): Promise<BlogSourceDto> {
    return this.service.postForSource(this.actor, id);
  }
  @Post('posts/drafts')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: BlogPostDraftDto })
  @ApiOkResponse({ type: BlogPostRecordDto })
  saveDraft(@Body() raw: unknown): Promise<BlogPostRecordDto> {
    return this.service.savePostDraft(this.actor, raw);
  }
  @Post('tags/changes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: BlogTagChangeDto })
  @ApiOkResponse({ type: BlogPostRecordDto, isArray: true })
  changeTags(@Body() raw: unknown): Promise<BlogPostRecordDto[]> {
    return this.service.changeTags(this.actor, raw);
  }
  @Post('previews')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: BlogPrepareDto })
  @ApiOkResponse({ type: BlogPreviewDto })
  async prepare(@Body() raw: unknown): Promise<BlogPreviewDto> {
    return this.previewDto(await this.service.preparePost(this.actor, raw));
  }
  @Post('site/previews')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: BlogRevisionDto })
  @ApiOkResponse({ type: BlogPreviewDto })
  async prepareSite(@Body() raw: unknown): Promise<BlogPreviewDto> {
    return this.previewDto(await this.service.prepareSite(this.actor, raw));
  }
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @Get('previews/:id')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogPreviewDto })
  async preview(@Param('id') id: string): Promise<BlogPreviewDto> {
    return this.previewDto(await this.service.getPreview(this.actor, id));
  }
  @Post('publications')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: BlogPublicationDto })
  @ApiOkResponse({ type: BlogReceiptDto })
  publish(@Body() raw: unknown): Promise<BlogReceiptDto> {
    return this.service.publish(this.actor, raw);
  }
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @Post('posts/:id/withdrawals')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: BlogWithdrawalDto })
  @ApiOkResponse({ type: BlogReceiptDto })
  withdraw(@Param('id') id: string, @Body() raw: unknown): Promise<BlogReceiptDto> {
    return this.service.withdraw(this.actor, id, raw);
  }
  private async previewDto(preview: Awaited<ReturnType<PublishingService['getPreview']>>) {
    const previous = await this.service.port.transaction(this.actor.workspaceId, tx =>
      preview.version > 1 ? tx.version(preview.ownerId, preview.version - 1) : Promise.resolve(null),
    );
    return toPreviewDto(preview, previous?.projection.html ?? null);
  }
}
