import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { AuthPrincipal } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/auth.decorators';
import { AssignmentService } from './assignment.service';
import { CourierAssignmentQueryDto } from './dto/assignment.dto';

/**
 * COURIER own-assignment collection (Requirements 7.1.22–7.1.26). Declared in
 * the assignments module so the courier profile module keeps no assignment
 * query logic.
 */
@Controller('couriers/me/assignments')
@Roles('COURIER')
export class CourierAssignmentsController {
  constructor(private readonly assignments: AssignmentService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async list(@CurrentUser() principal: AuthPrincipal, @Query() query: CourierAssignmentQueryDto) {
    return this.assignments.courierAssignments(principal.userId, query);
  }
}
