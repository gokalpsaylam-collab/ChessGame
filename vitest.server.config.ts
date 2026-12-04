import { defineConfig } from 'vitest/config';

// Server tests need PostgreSQL (TEST_DATABASE_URL, see docs/online.md). They share one
// database, so files run one after another.
export default defineConfig({
  test: { include: ['tests/server/**/*.test.ts'], testTimeout: 30000, fileParallelism: false },
});
