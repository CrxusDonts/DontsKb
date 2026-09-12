import { BadRequestException, Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { InvalidCredentials, LoginThrottled } from '../../domain/auth-session';
import {
  DeviceAuthorizationConsumed,
  DeviceAuthorizationDenied,
  DeviceAuthorizationExpired,
  DeviceAuthorizationNotDecidable,
  DeviceAuthorizationPending,
  DeviceAuthorizationSlowDown,
  DeviceCodeInvalid,
  DeviceUserCodeInvalid,
  DeviceUserCodeNotFound,
  RequestThrottled,
} from '../../domain/device-authorization';

type ProblemMapping = {
  status: number;
  code: string;
  title: string;
  retryAfterSeconds?: number;
  intervalSeconds?: number;
};

function problemFor(error: unknown): ProblemMapping {
  if (error instanceof DeviceAuthorizationPending)
    return {
      status: 400,
      code: 'AUTHORIZATION_PENDING',
      title: 'Authorization pending',
      retryAfterSeconds: Math.ceil(error.intervalMs / 1000),
    };
  if (error instanceof DeviceAuthorizationSlowDown)
    return {
      status: 400,
      code: 'SLOW_DOWN',
      title: 'Polling too fast',
      retryAfterSeconds: Math.ceil(error.intervalMs / 1000),
      intervalSeconds: Math.ceil(error.intervalMs / 1000),
    };
  if (error instanceof DeviceAuthorizationDenied)
    return { status: 400, code: 'ACCESS_DENIED', title: 'Authorization denied' };
  if (error instanceof DeviceAuthorizationExpired)
    return { status: 400, code: 'EXPIRED_TOKEN', title: 'Authorization expired' };
  if (error instanceof DeviceAuthorizationConsumed)
    return { status: 400, code: 'DEVICE_AUTHORIZATION_CONSUMED', title: 'Authorization already used' };
  if (error instanceof DeviceCodeInvalid)
    return { status: 400, code: 'DEVICE_CODE_INVALID', title: 'Invalid device code' };
  if (error instanceof DeviceUserCodeInvalid)
    return { status: 400, code: 'DEVICE_USER_CODE_INVALID', title: 'Invalid user code' };
  if (error instanceof DeviceUserCodeNotFound)
    return { status: 404, code: 'DEVICE_USER_CODE_NOT_FOUND', title: 'Unknown user code' };
  if (error instanceof DeviceAuthorizationNotDecidable)
    return error.reason === 'expired'
      ? { status: 409, code: 'DEVICE_AUTHORIZATION_EXPIRED', title: 'Authorization expired' }
      : { status: 409, code: 'DEVICE_AUTHORIZATION_ALREADY_DECIDED', title: 'Authorization already decided' };
  if (error instanceof RequestThrottled || error instanceof LoginThrottled) {
    return error instanceof RequestThrottled
      ? {
          status: 429,
          code: 'REQUEST_THROTTLED',
          title: 'Too many requests',
          retryAfterSeconds: error.retryAfterSeconds,
        }
      : { status: 429, code: 'LOGIN_THROTTLED', title: 'Too many login attempts', retryAfterSeconds: 60 };
  }
  if (error instanceof InvalidCredentials)
    return { status: 401, code: 'INVALID_CREDENTIALS', title: 'Invalid credentials' };
  if (error instanceof BadRequestException) return { status: 400, code: 'INVALID_REQUEST', title: 'Invalid request' };
  return { status: 500, code: 'INTERNAL_SERVER_ERROR', title: 'Internal server error' };
}

export function sendAuthProblem(error: unknown, response: Response): void {
  const { status, code, title, retryAfterSeconds, intervalSeconds } = problemFor(error);
  response.setHeader('Cache-Control', 'no-store');
  if (status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
  if (retryAfterSeconds !== undefined) response.setHeader('Retry-After', String(retryAfterSeconds));
  response
    .status(status)
    .type('application/problem+json')
    .json({
      type: `https://dontskb.local/problems/${code.toLowerCase().replaceAll('_', '-')}`,
      title,
      status,
      code,
      detail: title,
      ...(intervalSeconds === undefined ? {} : { interval: intervalSeconds }),
    });
}

@Catch()
export class AuthProblemDetailsFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    sendAuthProblem(error, host.switchToHttp().getResponse<Response>());
  }
}

export function bearerToken(header: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9._-]+)$/i.exec(header ?? '');
  if (!match?.[1] || match[1].length > 4096) throw new InvalidCredentials();
  return match[1];
}
