/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Served from a project subpath on GitHub Pages (/chromatic-layers/); root in dev.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/chromatic-layers/' : '/',
  resolve: {
    alias: {
      '@pipeline': fileURLToPath(new URL('./src/pipeline/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 4631,
    strictPort: true,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
  },
}));
