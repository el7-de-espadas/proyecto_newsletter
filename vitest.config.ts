import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const resolvePath = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@nl/domain': resolvePath('./packages/domain/src/index.ts'),
      '@nl/ingest': resolvePath('./packages/ingest/src/index.ts'),
      '@nl/marketdata': resolvePath('./packages/marketdata/src/index.ts'),
      '@nl/documents': resolvePath('./packages/documents/src/index.ts'),
      '@nl/analysis': resolvePath('./packages/analysis/src/index.ts'),
      '@nl/report': resolvePath('./packages/report/src/index.ts'),
      '@nl/pipeline': resolvePath('./packages/pipeline/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/src/**/*.test.ts', 'apps/**/src/**/*.test.ts'],
    environment: 'node',
  },
});
