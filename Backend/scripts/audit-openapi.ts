import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { APP_CONFIG } from '../src/config/app-config';
import { loadAppConfig } from '../src/config/config.loader';
import { buildOpenApiDocument } from '../src/docs/openapi.document';

/**
 * Developer utility: print each documented operation with whether it carries a
 * summary, a description, and documented responses. Used to audit Requirement
 * 13.1.13 coverage. Not part of any test suite.
 */
async function main(): Promise<void> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(loadAppConfig())
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api/v1', { exclude: ['api/docs'] });
  await app.init();

  const document = buildOpenApiDocument(app as unknown as INestApplication);
  const rows: string[] = [];
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const operation = (
        item as Record<
          string,
          | {
              summary?: string;
              description?: string;
              responses?: Record<string, unknown>;
              tags?: string[];
            }
          | undefined
        >
      )[method];
      if (!operation) {
        continue;
      }
      rows.push(
        [
          `${method.toUpperCase()} ${path}`,
          `summary=${operation.summary ? 'Y' : 'N'}`,
          `desc=${operation.description ? 'Y' : 'N'}`,
          `tags=${(operation.tags ?? []).join('|') || 'none'}`,
          `responses=${Object.keys(operation.responses ?? {}).join(',') || 'none'}`,
        ].join('  '),
      );
    }
  }
  // eslint-disable-next-line no-console
  console.log(rows.sort().join('\n'));
  // eslint-disable-next-line no-console
  console.log(`\nTOTAL=${rows.length}`);
  await app.close();
}

void main();
