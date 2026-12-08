/// <reference types="vitest" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The shared package ships CommonJS; the web app uses its TypeScript source directly so named imports work in Vite and Vitest.
const shared = fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@spectrace/shared': shared } },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
  test: { exclude: ['e2e/**', 'node_modules/**'], environment: 'jsdom', globals: true, setupFiles: ['./src/test/setup.ts'], css: false },
});
