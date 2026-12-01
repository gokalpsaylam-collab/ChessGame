import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
  worker: { format: 'es' },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 30000 },
} as any);
