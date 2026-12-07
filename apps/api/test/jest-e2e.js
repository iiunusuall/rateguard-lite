/**
 * Force test gateway semantics before AppModule loads `.env`.
 * Root `.env` often sets NODE_ENV=development, which would otherwise
 * block loopback mock upstreams used by Phase 3/4 e2e.
 */
process.env.NODE_ENV = 'test';
process.env.GATEWAY_ALLOW_LOOPBACK = 'true';

/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '..',
  testEnvironment: 'node',
  testRegex: '.e2e-spec.ts$',
  transform: {
    '^.+\\.(t|j)s$': '@swc/jest',
  },
  transformIgnorePatterns: ['node_modules/(?!(@nestjs)/)'],
  testTimeout: 30000,
};
