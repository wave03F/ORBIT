import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { RefreshTokenService } from './refresh-token.service';
import { RefreshRetentionService } from './refresh-retention.service';
import { LoginFailureLimiter } from './login-failure.limiter';
import { JwtService } from './jwt/jwt.service';
import { PASSWORD_HASHER } from './crypto/password-hasher.port';
import { BcryptPasswordHasher } from './crypto/bcrypt-password-hasher';

/**
 * Authentication module (Phase 3). Provides credential hashing, JWT issuance
 * and verification, refresh-token rotation/reuse handling, retention, login
 * failure admission, and the public/authenticated auth routes. JwtService and
 * PasswordService are exported so guards and the users controller can reuse
 * them without duplicating logic.
 */
@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    RefreshTokenService,
    RefreshRetentionService,
    LoginFailureLimiter,
    JwtService,
    { provide: PASSWORD_HASHER, useClass: BcryptPasswordHasher },
  ],
  exports: [
    AuthService,
    PasswordService,
    RefreshTokenService,
    RefreshRetentionService,
    JwtService,
    PASSWORD_HASHER,
  ],
})
export class AuthModule {}
