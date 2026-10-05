import type { Config } from 'jest';

/**
 * Integration test runner for PostgreSQL-backed tests (Tasks 2.11-2.13).
 * Runs *.integration.spec.ts serially against a disposable PostgreSQL 16 test
 * database. Requires DATABASE_URL to point at the test database and the
 * committed migrations to be applied before the suite.
 */
const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '((src|prisma|test)/.*\\.integration\\.spec)\\.ts$',
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
      },
    ],
  },
  moduleNameMapper: {
    '^@common/(.*)$': '<rootDir>/src/common/$1',
    '^@config/(.*)$': '<rootDir>/src/config/$1',
  },
  clearMocks: true,
  restoreMocks: true,
  detectOpenHandles: true,
  forceExit: false,
  testTimeout: 30000,
};

export default config;
