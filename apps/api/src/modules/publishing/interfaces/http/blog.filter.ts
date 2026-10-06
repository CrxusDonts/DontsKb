import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { Response } from 'express';
import { PublishingError } from '../../domain/blog';
@Catch()
export class BlogProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const code =
      error instanceof PublishingError
        ? error.code
        : error instanceof HttpException && error.getStatus() === 429
          ? 'RATE_LIMITED'
          : 'UNAVAILABLE';
    const statuses: Record<string, number> = {
      NOT_FOUND: 404,
      CONFLICT: 409,
      INVALID_INPUT: 400,
      NOT_CONFIGURED: 409,
      CONTENT_UNSUPPORTED: 422,
      UNAVAILABLE: 503,
      RATE_LIMITED: 429,
    };
    const status = statuses[code] ?? 503;
    response.setHeader('Cache-Control', 'no-store');
    if (status === 429) response.setHeader('Retry-After', '60');
    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://dontskb.local/problems/blog-${code.toLowerCase().replaceAll('_', '-')}`,
        title: 'Blog request failed',
        status,
        code,
        detail:
          error instanceof PublishingError
            ? error.message
            : status === 429
              ? '请求过于频繁，请稍后重试。'
              : '博客服务暂时不可用。',
      });
  }
}
