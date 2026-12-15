/** API tests run against a real Postgres (NFR-MNT-004): set TEST_DATABASE_URL. Run with --runInBand. */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.spec.ts'],
  setupFiles: ['<rootDir>/test/setup/env.ts'],
  globalSetup: '<rootDir>/test/setup/global-setup.js',
  transform: { '^.+\.ts$': ['ts-jest', { tsconfig: 'tsconfig.spec.json' }] },
  testTimeout: 30000,
  // Coverage gate (NFR-MNT-005): business logic only. Controllers, modules, main.ts and the seed are excluded (TBD-13).
  collectCoverageFrom: ['src/**/*.service.ts', 'src/**/*.repository.ts', 'src/impact/criteria-diff.ts', 'src/audit/audit.writer.ts', 'src/ai/{prompt,job-failure,interpret-output}.ts', 'src/ai/providers/*.provider.ts', 'src/ai/runners/*.runner.ts'],
  coverageReporters: ['text-summary', 'lcov'],
  // Baseline measured 2026-12-08: 99.8% of lines. The gate is the plan's 80%.
  coverageThreshold: { global: { lines: 80 } },
};
