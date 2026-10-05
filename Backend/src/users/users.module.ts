import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { UsersController } from './users.controller';
import { UserService } from './user.service';

/**
 * Users module. Exposes authenticated self-service profile reads/updates
 * (Requirement 4.1) plus the password-change route backed by AuthModule.
 */
@Module({
  imports: [AuthModule, AuditModule],
  controllers: [UsersController],
  providers: [UserService],
  exports: [UserService],
})
export class UsersModule {}
