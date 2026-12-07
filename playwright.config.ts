import { defineConfig, devices } from '@playwright/test';
import { realStackEnabled, stackEnvironment } from './tests/e2e/harness';

// Default: the mocked backend specs. With E2E_REAL_STACK=1: the real-stack specs
// (*.real.spec.ts) against the running local Supabase stack and Edge Functions.
const stack = stackEnvironment();

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: realStackEnabled ? /.*\.real\.spec\.ts/ : /.*\.spec\.ts/,
  testIgnore: realStackEnabled ? [] : [/.*\.real\.spec\.ts/],
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    env: realStackEnabled
      ? {
          VITE_SUPABASE_URL: stack.url,
          VITE_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
        }
      : {
          VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
          VITE_SUPABASE_PUBLISHABLE_KEY: 'local-playwright-publishable-key',
        },
  },
});
