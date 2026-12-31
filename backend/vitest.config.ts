import { defineConfig } from 'vitest/config';
export default defineConfig({
  ssr: { external: ['node:sqlite'] },
  resolve: { alias: { 'node:sqlite': 'node:sqlite' } },
  test: {
    include: ['../tests/**/*.test.ts'],
    testTimeout: 30000,
    server: { deps: { external: [/node:sqlite/] } },
    deps: { interopDefault: true },
  },
});
