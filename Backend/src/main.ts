import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import { Logger as PinoLogger } from 'nestjs-pino';
import type { Server } from 'node:http';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config/app-config';
import { loadAppConfig } from './config/config.loader';
import { ConfigValidationError } from './config/config-validation.error';
import { GracefulShutdownCoordinator } from './common/shutdown/graceful-shutdown.coordinator';
import { JsonContentTypeMiddleware } from './common/http/json-content-type.middleware';
import { setupDocumentation } from './docs/openapi.setup';

const MAX_BODY_BYTES = 1_048_576; // 1 MiB (Requirement 1.2.21)

async function bootstrap(): Promise<void> {
  // 1. Parse and validate configuration BEFORE creating any listener.
  let config: AppConfig;
  try {
    config = loadAppConfig();
  } catch (error) {
    const message =
      error instanceof ConfigValidationError ? error.message : 'Invalid configuration';
    // eslint-disable-next-line no-console
    console.error(message);
    process.exit(1);
    return;
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  // Believe `X-Forwarded-For` and `X-Forwarded-Proto` only when a trusted
  // terminator is declared. Left false, Express reports the real peer address
  // and transport, so a client cannot spoof either one. With it enabled, the
  // per-source-IP rate limits key on the real client address instead of
  // collapsing every request onto the proxy address.
  app.set('trust proxy', config.trustProxy ? 1 : false);

  // Use Pino as the application logger.
  app.useLogger(app.get(PinoLogger));

  // Enforce JSON-only media types and UTF-8 (Requirement 1.3.1) and the body
  // size limit (Requirement 1.2.21). CORS is handled by CorsMiddleware; Nest's
  // built-in CORS is intentionally not enabled.
  app.use(new JsonContentTypeMiddleware().handler());
  app.use(
    json({
      limit: MAX_BODY_BYTES,
      type: ['application/json', 'application/*+json'],
    }),
  );

  // Versioned JSON API root; /api/docs is deliberately excluded (1.1.11-1.1.12).
  app.setGlobalPrefix('api/v1', {
    exclude: ['api/docs'],
  });

  // Swagger UI and the OpenAPI JSON document (Requirement 13.1). Registered
  // only while SWAGGER_ENABLED is true.
  setupDocumentation(app, config);

  // Nest handles SIGTERM/SIGINT through our coordinator.
  app.enableShutdownHooks();

  await app.listen(config.port);
  const logger = new Logger('Bootstrap');
  logger.log(`ORBIT backend listening on port ${config.port} (${config.nodeEnv})`);

  registerSignalHandlers(app, config);
}

function registerSignalHandlers(app: NestExpressApplication, _config: AppConfig): void {
  const coordinator = app.get(GracefulShutdownCoordinator);
  const httpServer = app.getHttpServer() as Server;
  const logger = new Logger('Shutdown');

  let shuttingDown = false;
  const handle = (signal: NodeJS.Signals): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.log(`Received ${signal}; beginning graceful shutdown`);
    void coordinator
      .shutdown({
        closeHttpServer: () =>
          new Promise<void>((resolve) => {
            httpServer.close(() => resolve());
          }),
        closeSockets: async () => {
          // Realtime module (Phase 8) registers its own cleanup hook.
        },
        disconnectPersistence: async () => {
          // Persistence module (Phase 2) registers its own cleanup hook.
        },
      })
      .then(() => app.close())
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };

  process.on('SIGTERM', handle);
  process.on('SIGINT', handle);
}

void bootstrap();

// Export AppConfig token re-export for tooling convenience.
export { APP_CONFIG };
