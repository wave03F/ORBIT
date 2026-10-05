import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testEnvironment: 'node',
  // `pnpm test` runs unit, property, integration, Socket.IO, and security
  // specs in one pass (Requirement 14.1.2). Database-backed specs share one
  // test database, so the run is serial (Requirement 14.1.4).
  testRegex: '((src|prisma|test/integration)/.*\\.(spec|property\\.spec|integration\\.spec))\\.ts$',
  testPathIgnorePatterns: ['/node_modules/'],
  // Database-backed and bcrypt-bound specs need more than Jest's 5 s default.
  testTimeout: 30000,
  maxWorkers: 1,
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
        // Apply the same Swagger metadata transform the Nest CLI applies, so a
        // document generated under Jest matches the built artifact exactly.
        astTransformers: {
          before: ['<rootDir>/test/swagger-transformer.js'],
        },
      },
    ],
  },
  moduleNameMapper: {
    '^@common/(.*)$': '<rootDir>/src/common/$1',
    '^@config/(.*)$': '<rootDir>/src/config/$1',
  },
  // Coverage spans every non-generated application source file. Only test
  // files, the generated Prisma client, migrations, generated OpenAPI output,
  // and compiled output are excluded (Requirement 14.1.17). Modules, DTOs, and
  // the bootstrap entry point are application source and stay in scope.
  collectCoverageFrom: ['src/**/*.ts', 'prisma/seed-config.ts', '!src/**/*.spec.ts'],
  coveragePathIgnorePatterns: [
    '/node_modules/',
    '/dist/',
    '/test/',
    '/prisma/migrations/',
    '\\.d\\.ts$',
  ],
  coverageDirectory: '<rootDir>/coverage',
  coverageThreshold: {
    global: {
      lines: 80,
      statements: 80,
      functions: 80,
      branches: 75,
    },
  },
  clearMocks: true,
  restoreMocks: true,
  detectOpenHandles: true,
  forceExit: false,
};

export default config;
