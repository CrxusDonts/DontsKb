import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiNoContentResponse, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import type { ActorContext } from '@dontskb/shared';
import { DeviceAuthorizationService } from '../../application/device-authorization-service';
import { RequestThrottle } from '../../infrastructure/request-throttle';
import type { ActorContextRequest } from './actor-context.decorator';
import { AuthProblemDetailsFilter } from './auth-problem-details.filter';
import {
  DeviceAuthorizeDto,
  DeviceAuthorizationResponseDto,
  DeviceDecisionDto,
  DeviceDecisionResponseDto,
  DeviceInspectDto,
  DeviceInspectionResponseDto,
  DeviceSessionListDto,
  DeviceTokenDto,
  deviceAuthorizeSchema,
  deviceDecisionSchema,
  deviceInspectSchema,
  deviceTokenSchema,
} from './device.dto';
import { TokenPairDto } from './auth.dto';

@ApiTags('authentication')
@Controller('auth')
@UseFilters(AuthProblemDetailsFilter)
export class DeviceAuthController {
  constructor(
    @Inject(DeviceAuthorizationService) private readonly devices: DeviceAuthorizationService,
    @Inject(RequestThrottle) private readonly throttle: RequestThrottle,
  ) {}

  @Post('device/authorize')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: DeviceAuthorizeDto })
  @ApiOkResponse({ type: DeviceAuthorizationResponseDto })
  authorize(@Body() body: unknown, @Req() request: ActorContextRequest) {
    const parsed = deviceAuthorizeSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const source = request.socket.remoteAddress ?? 'unknown';
    this.throttle.consume(`authorize:${source}`, 10, 60_000, Date.now());
    return this.devices.authorize(parsed.data.displayName);
  }

  @Post('device/token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: DeviceTokenDto })
  @ApiOkResponse({ type: TokenPairDto })
  token(@Body() body: unknown, @Req() request: ActorContextRequest) {
    const parsed = deviceTokenSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const source = request.socket.remoteAddress ?? 'unknown';
    this.throttle.consume(`token:${source}`, 60, 60_000, Date.now());
    return this.devices.poll(parsed.data.deviceCode);
  }

  @Post('device/inspect')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiBody({ type: DeviceInspectDto })
  @ApiOkResponse({ type: DeviceInspectionResponseDto })
  async inspect(@Body() body: unknown, @Req() request: ActorContextRequest) {
    const parsed = deviceInspectSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const actor = requireActor(request);
    this.throttle.consume(`inspect:${actor.userId}`, 30, 60_000, Date.now());
    const inspection = await this.devices.inspect(parsed.data.userCode);
    return {
      displayName: inspection.displayName,
      status: inspection.status,
      createdAt: inspection.createdAt.toISOString(),
      expiresAt: inspection.expiresAt.toISOString(),
    };
  }

  @Post('device/decision')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiBody({ type: DeviceDecisionDto })
  @ApiOkResponse({ type: DeviceDecisionResponseDto })
  async decide(@Body() body: unknown, @Req() request: ActorContextRequest) {
    const parsed = deviceDecisionSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const actor = requireActor(request);
    this.throttle.consume(`decision:${actor.userId}`, 20, 60_000, Date.now());
    return this.devices.decide(parsed.data.userCode, parsed.data.decision, actor);
  }

  @Get('devices')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiOkResponse({ type: DeviceSessionListDto })
  async listDevices(@Req() request: ActorContextRequest) {
    const actor = requireActor(request);
    const sessions = await this.devices.listDevices(actor.userId);
    return {
      items: sessions.map(session => ({
        id: session.id,
        clientName: session.clientName,
        createdAt: session.createdAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        revokedAt: session.revokedAt === null ? null : session.revokedAt.toISOString(),
      })),
    };
  }

  @Post('devices/:id/revoke')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiNoContentResponse()
  async revokeDevice(@Param('id') id: string, @Req() request: ActorContextRequest): Promise<void> {
    const actor = requireActor(request);
    await this.devices.revokeDevice(actor.userId, id);
  }
}

function requireActor(request: ActorContextRequest): ActorContext {
  if (request.actorContext === undefined) throw new BadRequestException();
  return request.actorContext;
}
