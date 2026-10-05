import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PasswordService } from '../auth/password.service';
import { PasswordChangeRequestDto } from '../auth/dto/password-change-request.dto';
import { UserService } from './user.service';
import { UserProfileUpdateDto } from './dto/user-profile-update.dto';

/**
 * User self-service routes (Requirements 4.1.1–4.1.9 and 3.1.14–3.1.18).
 * Authentication is enforced by the global AccessAuthGuard, so this controller
 * never reimplements credential validation.
 */
@Controller('users')
export class UsersController {
  constructor(
    private readonly userService: UserService,
    private readonly passwordService: PasswordService,
  ) {}

  @Get('me')
  @HttpCode(HttpStatus.OK)
  async getMe(@CurrentUser() principal: AuthPrincipal) {
    return this.userService.getMe(principal.userId);
  }

  @Patch('me')
  @HttpCode(HttpStatus.OK)
  async updateMe(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: UserProfileUpdateDto,
    @Req() req: Request,
  ) {
    return this.userService.updateMe(principal.userId, dto, requireContext(req));
  }

  @Patch('me/password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: PasswordChangeRequestDto,
    @Req() req: Request,
  ) {
    return this.passwordService.changePassword(principal.userId, dto, requireContext(req));
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
