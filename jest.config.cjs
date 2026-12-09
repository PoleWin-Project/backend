/** @type {import('jest').Config} */
module.exports = {
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.jest.json' }] },
  moduleNameMapper: {
    '^@/(.*)\\.js$': '<rootDir>/src/$1.ts',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  testEnvironment: 'node',
  testMatch: ['**/*.test.ts'],
  // Les tests *.db.test.ts nécessitent un vrai PostgreSQL : lancés via `npm run test:db`.
  testPathIgnorePatterns: ['/node_modules/', '\\.db\\.test\\.ts$'],
  clearMocks: true,
  setupFiles: ['<rootDir>/src/__tests__/setup.cjs'],
  forceExit: true,
};
