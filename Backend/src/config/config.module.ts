import { DynamicModule, Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from './app-config';
import { ConfigService } from './config.service';
import { loadAppConfig } from './config.loader';

@Global()
@Module({})
export class ConfigModule {
  /**
   * Build the configuration module from an already-validated AppConfig.
   * The config is parsed in `main.ts` before the Nest app is created, so a
   * configuration failure prevents any listener from opening (Requirement
   * 1.2.17).
   */
  static forRoot(config: AppConfig = loadAppConfig()): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }, ConfigService],
      exports: [APP_CONFIG, ConfigService],
    };
  }
}
