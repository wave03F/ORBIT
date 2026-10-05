import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/auth.decorators';
import { ShipmentIdParamDto } from '../shipments/dto/shipment.dto';
import { AssignmentService } from './assignment.service';
import { AssignRequestDto, ReassignRequestDto } from './dto/assignment.dto';

/**
 * Assignment administration (Requirement 7.1). Every route here is ADMIN-only;
 * the RolesGuard denies other roles with 403 before any query or mutation.
 */
@Controller('shipments/:shipmentId')
@Roles('ADMIN')
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentService) {}

  @Post('assign')
  @HttpCode(HttpStatus.OK)
  async assign(
    @Param() params: ShipmentIdParamDto,
    @Body() dto: AssignRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.assignments.assign(params.shipmentId, dto, requireContext(req), principal.userId);
  }

  @Post('reassign')
  @HttpCode(HttpStatus.OK)
  async reassign(
    @Param() params: ShipmentIdParamDto,
    @Body() dto: ReassignRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.assignments.reassign(params.shipmentId, dto, requireContext(req), principal.userId);
  }

  @Get('assignments')
  @HttpCode(HttpStatus.OK)
  async history(@Param() params: ShipmentIdParamDto) {
    return this.assignments.history(params.shipmentId);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
