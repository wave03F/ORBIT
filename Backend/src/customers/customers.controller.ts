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
import { CustomerIdParamDto } from '../common/dto/id-param.dto';
import { RegisterRequestDto } from '../auth/dto/register-request.dto';
import { CustomerService } from './customer.service';
import { CustomerListQueryDto, CustomerUpdateDto } from './dto/customer.dto';

/**
 * Customer routes (Requirements 4.2.1–4.2.13). `/customers/me` is CUSTOMER
 * self-service; the collection and per-id routes are ADMIN-only and the
 * RolesGuard denies other roles with 403 before any query or mutation.
 */
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomerService) {}

  @Get('me')
  @Roles('CUSTOMER')
  @HttpCode(HttpStatus.OK)
  async getMine(@CurrentUser() principal: AuthPrincipal) {
    return this.customers.getMine(principal.userId);
  }

  @Patch('me')
  @Roles('CUSTOMER')
  @HttpCode(HttpStatus.OK)
  async updateMine(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: CustomerUpdateDto,
    @Req() req: Request,
  ) {
    return this.customers.updateMine(principal.userId, dto, requireContext(req));
  }

  @Post()
  @Roles('ADMIN')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: RegisterRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.customers.createByAdmin(dto, requireContext(req), principal.userId);
  }

  @Get()
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async list(@Query() query: CustomerListQueryDto) {
    return this.customers.list(query);
  }

  @Get(':customerId')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async getById(@Param() params: CustomerIdParamDto) {
    return this.customers.getById(params.customerId);
  }

  @Patch(':customerId')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async updateById(
    @Param() params: CustomerIdParamDto,
    @Body() dto: CustomerUpdateDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.customers.updateById(params.customerId, dto, requireContext(req), principal.userId);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
