import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/auth.decorators';
import { CourierIdParamDto } from '../common/dto/id-param.dto';
import { CourierService } from './courier.service';
import {
  CourierAvailabilityDto,
  CourierCreateRequestDto,
  CourierListQueryDto,
  CourierUpdateRequestDto,
} from './dto/courier.dto';

/**
 * Courier routes (Requirements 4.3.1–4.3.15, 4.3.23). `/couriers/me` routes are
 * COURIER-only; creation, collection, and per-id routes are ADMIN-only and the
 * RolesGuard denies other roles with 403 before any query or mutation.
 */
@Controller('couriers')
export class CouriersController {
  constructor(private readonly couriers: CourierService) {}

  @Get('me')
  @Roles('COURIER')
  @HttpCode(HttpStatus.OK)
  async getMine(@CurrentUser() principal: AuthPrincipal) {
    return this.couriers.getMine(principal.userId);
  }

  @Patch('me/availability')
  @Roles('COURIER')
  @HttpCode(HttpStatus.OK)
  async setAvailability(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: CourierAvailabilityDto,
    @Req() req: Request,
  ) {
    return this.couriers.setAvailability(principal.userId, dto, requireContext(req));
  }

  @Post()
  @Roles('ADMIN')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CourierCreateRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.couriers.createByAdmin(dto, requireContext(req), principal.userId);
  }

  @Get()
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async list(@Query() query: CourierListQueryDto) {
    return this.couriers.list(query);
  }

  @Get(':courierId')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async getById(@Param() params: CourierIdParamDto) {
    return this.couriers.getById(params.courierId);
  }

  @Patch(':courierId')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async updateById(
    @Param() params: CourierIdParamDto,
    @Body() dto: CourierUpdateRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.couriers.updateById(params.courierId, dto, requireContext(req), principal.userId);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
