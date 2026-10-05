import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from './app-config';

/** Thin injectable accessor over the immutable AppConfig. */
@Injectable()
export class ConfigService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get(): AppConfig {
    return this.config;
  }
}
