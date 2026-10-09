import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import { writeFileSync } from 'node:fs';
import { AppModule } from '../src/app.module';
import { APP_CONFIG } from '../src/config/app-config';
import { loadAppConfig } from '../src/config/config.loader';
import { buildOpenApiDocument } from '../src/docs/openapi.document';
import { PrismaService } from '../src/persistence/prisma.service';

/**
 * Developer utility: build the OpenAPI document offline (no HTTP server) and
 * write it to the path given as the first CLI argument. Used to feed the
 * frontend's openapi-typescript codegen without running the backend.
 */
async function main(): Promise<void> {
  const outPath = process.argv[2] ?? 'openapi.json';
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(loadAppConfig())
    .overrideProvider(PrismaService)
    .useValue({ onModuleInit: async () => {}, onModuleDestroy: async () => {} })
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api/v1', { exclude: ['api/docs'] });
  await app.init();

  const document = buildOpenApiDocument(app as unknown as INestApplication);
  writeFileSync(outPath, JSON.stringify(document, null, 2), 'utf8');
  // eslint-disable-next-line no-console
  console.log(`Wrote OpenAPI document to ${outPath}`);
  await app.close();
}

void main();
