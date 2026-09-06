import { BadRequestException, Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { InvalidCredentials, LoginThrottled } from '../../domain/auth-session';

export function sendAuthProblem(error: unknown, response: Response): void {
  const [status, code, title] = error instanceof InvalidCredentials ? [401, 'INVALID_CREDENTIALS', 'Invalid credentials'] as const
    : error instanceof LoginThrottled ? [429, 'LOGIN_THROTTLED', 'Too many login attempts'] as const
    : error instanceof BadRequestException ? [400, 'INVALID_REQUEST', 'Invalid request'] as const
    : [500, 'INTERNAL_SERVER_ERROR', 'Internal server error'] as const;
  response.setHeader('Cache-Control', 'no-store');
  if (status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
  if (status === 429) response.setHeader('Retry-After', '60');
  response.status(status).type('application/problem+json').json({ type: `https://dontskb.local/problems/${code.toLowerCase().replaceAll('_', '-')}`, title, status, code, detail: title });
}

@Catch()
export class AuthProblemDetailsFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void { sendAuthProblem(error, host.switchToHttp().getResponse<Response>()); }
}

export function bearerToken(header: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9._-]+)$/i.exec(header ?? '');
  if (!match?.[1] || match[1].length > 4096) throw new InvalidCredentials();
  return match[1];
}
