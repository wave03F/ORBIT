import type { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AppConfig } from '../config/app-config';
import { buildOpenApiDocument } from './openapi.document';

/** The Swagger UI path, served outside the versioned API root (13.1.1). */
export const SWAGGER_UI_PATH = 'api/docs';
/** The OpenAPI JSON path, served inside the versioned API root (13.1.2). */
export const OPENAPI_JSON_PATH = '/api/v1/openapi.json';

/**
 * Register the documentation routes. When `SWAGGER_ENABLED` is false nothing is
 * registered, so both paths fall through to the standard not-found handler and
 * return an Error_Envelope with no documentation content (13.1.3).
 *
 * Reading either route performs no database write and no outbound request: the
 * document is generated once, in process, from decorator metadata (13.1.20).
 */
export function setupDocumentation(app: INestApplication, config: AppConfig): void {
  if (!config.swaggerEnabled) {
    return;
  }

  const document = buildOpenApiDocument(app);

  // The JSON document is served explicitly so the path is exact.
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get(OPENAPI_JSON_PATH, (_req: Request, res: Response) => {
    res.status(200);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(document));
  });

  SwaggerModule.setup(SWAGGER_UI_PATH, app, document, {
    // The JSON document is published at the exact versioned path above.
    jsonDocumentUrl: 'api/docs/openapi-ui.json',
    swaggerOptions: {
      persistAuthorization: false,
      tryItOutEnabled: true,
    },
    customSiteTitle: 'ORBIT Backend API',
  });
}
