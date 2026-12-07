import { defineConfig, devices } from '@playwright/test';
import { stackEnvironment } from './tests/e2e/harness';

// End-to-end specs run against the local Supabase stack and Edge Functions
// (`npm run start:local`, with ENABLE_TEST_EVENTS=1 for the practice event). The app is
// served with the practice event's screens built in.
const stack = stackEnvironment();

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /.*\.spec\.ts/,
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
    env: {
      VITE_SUPABASE_URL: stack.url,
      VITE_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
      VITE_ENABLE_TEST_EVENTS: '1',
    },
  },
});
