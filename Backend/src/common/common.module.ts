import { Global, Module } from '@nestjs/common';
import { CLOCK } from './ports/clock.port';
import { UUID_SOURCE } from './ports/uuid.port';
import { SECURE_RANDOM_SOURCE } from './ports/secure-random.port';
import { SLIDING_WINDOW_LIMITER } from './ports/rate-limiter.port';
import { SystemClock } from './providers/system-clock';
import { CryptoUuidSource } from './providers/crypto-uuid.source';
import { CryptoSecureRandomSource } from './providers/crypto-secure-random.source';
import { InMemorySlidingWindowLimiter } from './providers/in-memory-sliding-window.limiter';
import { ShutdownRegistry } from './shutdown/shutdown-registry';
import { InflightTracker } from './shutdown/inflight-tracker';
import { GracefulShutdownCoordinator } from './shutdown/graceful-shutdown.coordinator';
import { SuccessEnvelopeInterceptor } from './interceptors/success-envelope.interceptor';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { PostCommitDispatcherHolder } from './realtime/post-commit-dispatcher.holder';

/**
 * Global common module providing deterministic ports, boundary pipeline
 * building blocks, and shutdown coordination. Domain contracts live in
 * `contracts/` and `ports/` and stay free of NestJS and Prisma types.
 */
@Global()
@Module({
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    { provide: UUID_SOURCE, useClass: CryptoUuidSource },
    { provide: SECURE_RANDOM_SOURCE, useClass: CryptoSecureRandomSource },
    { provide: SLIDING_WINDOW_LIMITER, useFactory: () => new InMemorySlidingWindowLimiter() },
    ShutdownRegistry,
    InflightTracker,
    GracefulShutdownCoordinator,
    SuccessEnvelopeInterceptor,
    GlobalExceptionFilter,
    PostCommitDispatcherHolder,
  ],
  exports: [
    CLOCK,
    UUID_SOURCE,
    SECURE_RANDOM_SOURCE,
    SLIDING_WINDOW_LIMITER,
    ShutdownRegistry,
    InflightTracker,
    GracefulShutdownCoordinator,
    SuccessEnvelopeInterceptor,
    GlobalExceptionFilter,
    PostCommitDispatcherHolder,
  ],
})
export class CommonModule {}
