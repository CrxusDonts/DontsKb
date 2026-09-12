import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from '../../application/auth-service';
import { LoginThrottle } from '../../infrastructure/login-throttle';
import type { ActorContextRequest } from './actor-context.decorator';
import { AuthProblemDetailsFilter, bearerToken } from './auth-problem-details.filter';
import { CurrentIdentityDto, LoginDto, loginSchema, TokenPairDto } from './auth.dto';

@ApiTags('authentication')
@Controller('auth')
@UseFilters(AuthProblemDetailsFilter)
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(LoginThrottle) private readonly throttle: LoginThrottle,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({ type: TokenPairDto })
  async login(@Body() body: unknown, @Req() request: ActorContextRequest): Promise<TokenPairDto> {
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    // socket.remoteAddress is the connection peer, independent of attacker-supplied proxy headers.
    this.throttle.consume(parsed.data.email, request.socket.remoteAddress ?? 'unknown', Date.now());
    return this.auth.login(parsed.data.email, parsed.data.password);
  }

  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('refreshToken')
  @ApiOkResponse({ type: TokenPairDto })
  refresh(@Headers('authorization') authorization: string | undefined): Promise<TokenPairDto> {
    return this.auth.refresh(bearerToken(authorization));
  }

  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('refreshToken')
  @ApiNoContentResponse()
  logout(@Headers('authorization') authorization: string | undefined): Promise<void> {
    return this.auth.logout(bearerToken(authorization));
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiOkResponse({ type: CurrentIdentityDto })
  me(@Req() request: ActorContextRequest): CurrentIdentityDto {
    return request.actorContext!;
  }
}
