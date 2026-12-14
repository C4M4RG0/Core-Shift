import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@main': resolve(rootDir, 'src/main'),
      '@shared': resolve(rootDir, 'src/shared'),
      '@core': resolve(rootDir, 'src/core'),
      '@optimizations': resolve(rootDir, 'src/optimizations'),
      '@scripts': resolve(rootDir, 'scripts'),
      '@renderer': resolve(rootDir, 'src/renderer')
    }
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/core/**/*.ts', 'src/shared/**/*.ts']
    }
  }
});
