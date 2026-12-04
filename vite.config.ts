import { defineConfig } from 'vite';

// The online server (npm run server, port 8787) answers /api and /ws; in development Vite forwards them.
const api = process.env.ONLINE_SERVER ?? 'http://127.0.0.1:8787';
const proxy = { '/api': api, '/health': api, '/ws': { target: api.replace(/^http/, 'ws'), ws: true } };

export default defineConfig({
  base: './',
  server: { proxy },
  preview: { proxy },
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
  worker: { format: 'es' },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 30000 },
} as any);
