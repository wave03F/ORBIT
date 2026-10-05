import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/auth.decorators';
import { UserIdParamDto } from '../common/dto/id-param.dto';
import { UserStatusDto } from '../couriers/dto/courier.dto';
import { AnalyticsQueryDto, ShipmentAnalyticsQueryDto } from '../analytics/dto/analytics.dto';
import { AnalyticsService } from '../analytics/analytics.service';
import { AdminUserService } from './admin-user.service';
import { AdminQueryService } from './admin-query.service';
import { AdminUserListQueryDto, AuditLogQueryDto } from './dto/admin.dto';

/**
 * Administration routes (Requirements 9.1–9.2). Every `/admin` operation is
 * ADMIN-only; the RolesGuard denies other roles with 403 before any service
 * query (Requirement 9.1.13).
 */
@Controller('admin')
@Roles('ADMIN')
export class AdminController {
  constructor(
    private readonly adminUsers: AdminUserService,
    private readonly adminQueries: AdminQueryService,
    private readonly analytics: AnalyticsService,
  ) {}

  @Get('users')
  @HttpCode(HttpStatus.OK)
  async listUsers(@Query() query: AdminUserListQueryDto) {
    return this.adminQueries.listUsers(query);
  }

  @Get('users/:userId')
  @HttpCode(HttpStatus.OK)
  async getUser(@Param() params: UserIdParamDto) {
    return this.adminQueries.getUser(params.userId);
  }

  @Patch('users/:userId/status')
  @HttpCode(HttpStatus.OK)
  async setUserStatus(
    @Param() params: UserIdParamDto,
    @Body() dto: UserStatusDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.adminUsers.setStatus(params.userId, dto, requireContext(req), principal.userId);
  }

  @Get('audit-logs')
  @HttpCode(HttpStatus.OK)
  async listAuditLogs(@Query() query: AuditLogQueryDto) {
    return this.adminQueries.listAuditLogs(query);
  }

  @Get('analytics/overview')
  @HttpCode(HttpStatus.OK)
  async overview(@Query() query: AnalyticsQueryDto) {
    return this.analytics.overview(query);
  }

  @Get('analytics/shipments')
  @HttpCode(HttpStatus.OK)
  async shipmentAnalytics(@Query() query: ShipmentAnalyticsQueryDto) {
    return this.analytics.shipments(query);
  }

  @Get('analytics/couriers')
  @HttpCode(HttpStatus.OK)
  async courierAnalytics(@Query() query: AnalyticsQueryDto) {
    return this.analytics.couriers(query);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
