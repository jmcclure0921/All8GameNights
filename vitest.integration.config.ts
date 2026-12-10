import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['tests/integration/**/*.test.ts'],
      // The speed test runs on its own (`npm run speedtest`) on the hosting machine.
      exclude: ['tests/integration/load.test.ts', 'node_modules/**'],
      setupFiles: ['./tests/integration/setup.ts'],
      // Takes out the library items a run creates, even after a crash (scripts/lib/test-ledger.mjs).
      globalSetup: ['./tests/integration/global-setup.ts'],
      testTimeout: 30000,
    },
  }),
);
