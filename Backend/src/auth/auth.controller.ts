import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequestContext } from '../common/contracts/request-context';
import { PublicRoute } from '../common/decorators/auth.decorators';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthPrincipal } from '../common/contracts/request-context';
import { AuthService } from './auth.service';
import { RegisterRequestDto } from './dto/register-request.dto';
import { LoginRequestDto } from './dto/login-request.dto';
import { TokenRequestDto } from './dto/token-request.dto';

/**
 * Authentication routes (Requirements 3.1.1–3.1.13, 3.2.6–3.2.14). Register,
 * login, refresh, and logout are public; logout-all and `auth/me` require a
 * valid access token enforced by the global AccessAuthGuard.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @PublicRoute()
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() dto: RegisterRequestDto, @Req() req: Request) {
    return this.authService.register(dto, requireContext(req));
  }

  @Post('login')
  @PublicRoute()
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginRequestDto, @Req() req: Request) {
    return this.authService.login(dto, requireContext(req));
  }

  @Post('refresh')
  @PublicRoute()
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() dto: TokenRequestDto, @Req() req: Request) {
    return this.authService.refresh(dto.refreshToken, requireContext(req));
  }

  @Post('logout')
  @PublicRoute()
  @HttpCode(HttpStatus.OK)
  async logout(@Body() dto: TokenRequestDto) {
    return this.authService.logout(dto.refreshToken);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  async logoutAll(@Req() req: Request) {
    return this.authService.logoutAll(requireContext(req));
  }

  @Get('me')
  @HttpCode(HttpStatus.OK)
  async me(@CurrentUser() principal: AuthPrincipal) {
    return this.authService.me(principal.userId);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
