import { Readable } from 'node:stream';
import {
  Controller,
  Get,
  Header,
  HttpException,
  Inject,
  Param,
  Query,
  Req,
  Res,
  StreamableFile,
  UseFilters,
} from '@nestjs/common';
import { ApiHeader, ApiOkResponse, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AssetService } from '../../../assets/application/asset-service';
import { PublishingService } from '../../application/publishing-service';
import { PublishingError, parsePublishingInput } from '../../domain/blog';
import {
  BlogPageDto,
  BlogPostDto,
  BlogSiteDto,
  BlogSitemapEntryDto,
  BlogSitemapRangeDto,
  BlogTagCountDto,
  toPublicPost,
  toPublicSite,
  toPublicSummary,
} from './blog.dto';
import { BlogProblemFilter } from './blog.filter';
import { blogVisitor } from './blog-visitor';

const pageQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    tag: z
      .string()
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional(),
  })
  .strict();
const searchQuery = z
  .object({ page: z.coerce.number().int().min(1).max(10_000).default(1), q: z.string().trim().max(100).default('') })
  .strict();
const buckets = new Map<string, { count: number; expiresAt: number }>();
@ApiTags('public-blog')
@UseFilters(BlogProblemFilter)
@Controller('public/blog')
export class PublicBlogController {
  constructor(
    @Inject(PublishingService) private readonly service: PublishingService,
    @Inject(AssetService) private readonly assets: AssetService,
  ) {}
  private limit(request: Request, search = false) {
    if (!this.service.origin) throw new PublishingError('NOT_FOUND', '内容不存在。');
    const visitor = blogVisitor(request);
    if (visitor.health) return;
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.expiresAt <= now) buckets.delete(key);
    const key = `${search ? 'search' : 'read'}:${visitor.key}`;
    if (buckets.size > 10_000) throw new HttpException('', 429);
    const bucket = buckets.get(key) ?? { count: 0, expiresAt: now + 60_000 };
    if (++bucket.count > (search ? 120 : 1200)) throw new HttpException('', 429);
    buckets.set(key, bucket);
  }
  @Get('site')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogSiteDto })
  async site(@Req() request: Request): Promise<BlogSiteDto> {
    this.limit(request);
    const site = await this.service.port.publicSite();
    if (!site) throw new PublishingError('NOT_FOUND', '站点尚未发布。');
    return toPublicSite(site);
  }
  @Get('posts')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogPageDto })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'tag', required: false, type: String })
  async posts(@Req() request: Request, @Query() raw: unknown): Promise<BlogPageDto> {
    this.limit(request);
    const input = parsePublishingInput(pageQuery, raw);
    const result = await this.service.port.publicPosts({
      page: input.page,
      ...(input.tag === undefined ? {} : { tag: input.tag }),
    });
    return { items: result.items.map(toPublicSummary), page: result.page, total: result.total };
  }
  @Get('archive')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogPageDto })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async archive(@Req() request: Request, @Query() raw: unknown): Promise<BlogPageDto> {
    this.limit(request);
    const input = parsePublishingInput(
      z.object({ page: z.coerce.number().int().min(1).max(1000000).default(1) }).strict(),
      raw,
    );
    const page = await this.service.port.publicPosts({ page: input.page, chronological: true });
    return { ...page, items: page.items.map(toPublicSummary) };
  }
  @Get('feed')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogPageDto })
  async feed(@Req() request: Request): Promise<BlogPageDto> {
    this.limit(request);
    const page = await this.service.port.publicPosts({ page: 1, chronological: true, limit: 50 });
    return { ...page, items: page.items.map(toPublicSummary) };
  }
  @Get('sitemap')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogSitemapRangeDto, isArray: true })
  async sitemap(@Req() request: Request): Promise<BlogSitemapRangeDto[]> {
    this.limit(request);
    return this.service.port.sitemapRanges();
  }
  @Get('sitemap/entries')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogSitemapEntryDto, isArray: true })
  @ApiQuery({ name: 'lower', required: false, type: String })
  @ApiQuery({ name: 'upper', required: false, type: String })
  async sitemapEntries(@Req() request: Request, @Query() raw: unknown): Promise<BlogSitemapEntryDto[]> {
    this.limit(request);
    const input = parsePublishingInput(
      z.object({ lower: z.uuid().optional(), upper: z.uuid().optional() }).strict(),
      raw,
    );
    return this.service.port.sitemapEntries({ lower: input.lower ?? null, upper: input.upper ?? null });
  }
  @Get('posts/:slug')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogPostDto })
  @ApiParam({ name: 'slug', type: String })
  async post(@Req() request: Request, @Param('slug') slug: string): Promise<BlogPostDto> {
    this.limit(request);
    parsePublishingInput(
      z
        .string()
        .max(100)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
      slug,
    );
    const post = await this.service.port.publicPost(slug);
    if (!post) throw new PublishingError('NOT_FOUND', '文章不存在。');
    return toPublicPost(post);
  }
  @Get('tags')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogTagCountDto, isArray: true })
  async tags(@Req() request: Request): Promise<BlogTagCountDto[]> {
    this.limit(request);
    return (await this.service.port.publicTags()).map(tag => ({ name: tag.name, slug: tag.slug, count: tag.count }));
  }
  @Get('search')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BlogPageDto })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async search(@Req() request: Request, @Query() raw: unknown): Promise<BlogPageDto> {
    this.limit(request, true);
    const input = parsePublishingInput(searchQuery, raw);
    if (!input.q) return { items: [], page: input.page, total: 0 };
    const result = await this.service.port.publicPosts({ page: input.page, query: input.q });
    return { items: result.items.map(toPublicSummary), page: result.page, total: result.total };
  }
  @Get('media/:ownerId/:version/:key')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOkResponse({ description: 'Current publication manifest resource bytes. No redirects or private grants.' })
  @ApiHeader({ name: 'If-None-Match', required: false, description: 'Validator for a cached public image.' })
  @ApiResponse({ status: 304, description: 'Current public image has not changed.' })
  @ApiParam({ name: 'ownerId', type: String, format: 'uuid' })
  @ApiParam({ name: 'version', type: Number })
  @ApiParam({ name: 'key', type: String, format: 'uuid' })
  async media(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('ownerId') ownerId: string,
    @Param('version') version: string,
    @Param('key') key: string,
  ): Promise<StreamableFile | undefined> {
    this.limit(request);
    const parsed = z
      .object({ ownerId: z.uuid(), version: z.coerce.number().int().positive(), key: z.uuid() })
      .safeParse({ ownerId, version, key });
    if (!parsed.success) throw new PublishingError('NOT_FOUND', '资源不存在。');
    const resource = await this.service.port.publicMedia(parsed.data.ownerId, parsed.data.version, parsed.data.key);
    if (!resource) throw new PublishingError('NOT_FOUND', '资源不存在。');
    if (resource.avatar || (!resource.download && resource.mimeType.startsWith('image/'))) {
      response.setHeader('Cache-Control', resource.avatar ? 'private, max-age=86400' : 'private, no-cache');
      response.setHeader('ETag', `"${parsed.data.ownerId}/${parsed.data.version}/${parsed.data.key}"`);
      if (request.fresh) {
        response.status(304);
        return;
      }
    }
    const stream = await this.assets.streamPublicationAsset(resource.workspaceId, resource.assetId);
    const filename = resource.filename.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 200);
    const disposition = resource.download ? `attachment; filename*=UTF-8''${encodeURIComponent(filename)}` : 'inline';
    const file = new StreamableFile(Readable.from(stream), {
      type: resource.mimeType,
      disposition,
      length: resource.size,
    });
    file.setErrorHandler((_error, response) => {
      if (!response.headersSent) response.statusCode = 503;
      response.end();
    });
    return file;
  }
}
