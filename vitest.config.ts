import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // A CI runner has two cores to the four workers, and the plans take three times as long.
    testTimeout: process.env.CI ? 360_000 : 120_000,
    // Four workers leave the machine room for what else it runs.
    maxWorkers: 4,
  },
});
