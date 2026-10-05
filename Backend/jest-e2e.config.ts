import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '(test/.*\\.e2e-spec)\\.ts$',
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
  clearMocks: true,
  restoreMocks: true,
  detectOpenHandles: true,
  forceExit: false,
};

export default config;
