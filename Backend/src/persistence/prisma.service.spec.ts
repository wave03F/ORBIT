import type { AppConfig } from '../config/app-config';

const connectMock = jest.fn<Promise<void>, []>();
const disconnectMock = jest.fn<Promise<void>, []>();
const constructorSpy = jest.fn<void, [unknown]>();

jest.mock('@prisma/client', () => ({
  PrismaClient: class {
    $connect = connectMock;
    $disconnect = disconnectMock;
    constructor(options: unknown) {
      constructorSpy(options);
    }
  },
}));

// Imported after the mock is registered so the subclass extends the mock.
// eslint-disable-next-line @typescript-eslint/no-var-requires
import { PrismaService } from './prisma.service';

function configWithUrl(url: string): AppConfig {
  return {
    databaseUrl: { reveal: () => url },
  } as unknown as AppConfig;
}

describe('PrismaService', () => {
  beforeEach(() => {
    connectMock.mockReset().mockResolvedValue(undefined);
    disconnectMock.mockReset().mockResolvedValue(undefined);
    constructorSpy.mockReset();
  });

  it('passes the revealed datasource URL and log config to PrismaClient', () => {
    new PrismaService(configWithUrl('postgres://localhost:5432/orbit'));
    expect(constructorSpy).toHaveBeenCalledWith({
      datasources: { db: { url: 'postgres://localhost:5432/orbit' } },
      log: ['warn', 'error'],
    });
  });

  it('connects on module init', async () => {
    const service = new PrismaService(configWithUrl('postgres://db'));
    await service.onModuleInit();
    expect(connectMock).toHaveBeenCalledTimes(1);
  });

  it('disconnects on module destroy', async () => {
    const service = new PrismaService(configWithUrl('postgres://db'));
    await service.onModuleDestroy();
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  });

  it('propagates a connection failure from init', async () => {
    connectMock.mockRejectedValueOnce(new Error('connect boom'));
    const service = new PrismaService(configWithUrl('postgres://db'));
    await expect(service.onModuleInit()).rejects.toThrow('connect boom');
  });

  it('propagates a disconnect failure from destroy', async () => {
    disconnectMock.mockRejectedValueOnce(new Error('disconnect boom'));
    const service = new PrismaService(configWithUrl('postgres://db'));
    await expect(service.onModuleDestroy()).rejects.toThrow('disconnect boom');
  });
});
