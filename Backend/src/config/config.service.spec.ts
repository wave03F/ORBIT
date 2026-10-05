import { ConfigService } from './config.service';
import type { AppConfig } from './app-config';

describe('ConfigService', () => {
  it('returns the injected immutable AppConfig instance', () => {
    const config = { nodeEnv: 'test', port: 3000 } as unknown as AppConfig;
    const service = new ConfigService(config);
    expect(service.get()).toBe(config);
  });

  it('returns the same reference on repeated calls', () => {
    const config = { nodeEnv: 'development' } as unknown as AppConfig;
    const service = new ConfigService(config);
    expect(service.get()).toBe(service.get());
  });
});
