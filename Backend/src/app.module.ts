import { MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { APP_CONFIG, AppConfig } from './config/app-config';
import { ConfigModule } from './config/config.module';
import { CommonModule } from './common/common.module';
import { buildLoggerParams } from './common/logging/logger.config';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { SuccessEnvelopeInterceptor } from './common/interceptors/success-envelope.interceptor';
import { RequestContextMiddleware } from './common/http/request-context.middleware';
import { CorsMiddleware } from './common/http/cors.middleware';
import { HealthModule } from './health/health.module';
import { PersistenceModule } from './persistence/persistence.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { CustomersModule } from './customers/customers.module';
import { CouriersModule } from './couriers/couriers.module';
import { ShipmentsModule } from './shipments/shipments.module';
import { EventsModule } from './events/events.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuditModule } from './audit/audit.module';
import { AssignmentsModule } from './assignments/assignments.module';
import { LocationsModule } from './locations/locations.module';
import { RealtimeModule } from './realtime/realtime.module';
import { AdminModule } from './admin/admin.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { QrModule } from './qr/qr.module';
import { PublicTrackingModule } from './public-tracking/public-tracking.module';
import { AiModule } from './ai/ai.module';
import { DocumentationModule } from './documentation/documentation.module';
import { AccessAuthGuard } from './common/guards/access-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { DefaultRateLimitGuard } from './common/guards/default-rate-limit.guard';
/**
 * Root application module. The AppConfig is parsed in main.ts before the Nest
 * app is created and injected here via ConfigModule.forRoot, so configuration
 * failures prevent any listener from opening (Requirement 1.2.17).
 */
@Module({
  imports: [
    ConfigModule.forRoot(),
    CommonModule,
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => buildLoggerParams(config),
    }),
    PersistenceModule,
    HealthModule,
    AuthModule,
    UsersModule,
    CustomersModule,
    CouriersModule,
    ShipmentsModule,
    EventsModule,
    NotificationsModule,
    AuditModule,
    AssignmentsModule,
    LocationsModule,
    RealtimeModule,
    AdminModule,
    AnalyticsModule,
    QrModule,
    PublicTrackingModule,
    AiModule,
    DocumentationModule,
  ],
  providers: [
    {
      provide: APP_PIPE,
      useFactory: () =>
        new ValidationPipe({
          // Reject any field outside the DTO allowlist (Requirement 1.3.3).
          whitelist: true,
          forbidNonWhitelisted: true,
          // Explicit transform; no implicit primitive conversion
          // (Requirement 1.3.2 — conversions are opt-in per DTO).
          transform: true,
          transformOptions: { enableImplicitConversion: false },
          forbidUnknownValues: true,
        }),
    },
    { provide: APP_INTERCEPTOR, useExisting: SuccessEnvelopeInterceptor },
    { provide: APP_FILTER, useExisting: GlobalExceptionFilter },
    // Global guard order: authenticate, then enforce roles, then rate limits.
    // APP_GUARD providers run in array order (Requirements 3.3.1–3.3.20).
    { provide: APP_GUARD, useClass: AccessAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: DefaultRateLimitGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Request context + security headers run first, then CORS admission.
    consumer.apply(RequestContextMiddleware, CorsMiddleware).forRoutes('*');
  }
}
