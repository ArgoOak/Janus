import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@janus/config': fileURLToPath(new URL('./packages/config/src/index.ts', import.meta.url)),
      '@janus/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@janus/github': fileURLToPath(new URL('./packages/github/src/index.ts', import.meta.url)),
      '@janus/rules': fileURLToPath(new URL('./packages/rules/src/index.ts', import.meta.url)),
      '@janus/reporter': fileURLToPath(
        new URL('./packages/reporter/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'tests/**/*.test.ts'],
    passWithNoTests: false,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        lines: 90,
        'packages/config/src/**/*.ts': { lines: 95 },
        'packages/core/src/**/*.ts': { lines: 95 },
        'packages/rules/src/**/*.ts': { lines: 95 },
        'packages/github/src/**/*.ts': { lines: 85 },
        'packages/reporter/src/**/*.ts': { lines: 85 },
      },
    },
  },
});
