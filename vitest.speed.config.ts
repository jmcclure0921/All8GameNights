import { readFileSync } from 'node:fs';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// The speed test uses the organiser PIN the functions were started with. Unless it is
// exported, read it from supabase/functions/.env, as `npm run start:local` does.
if (!process.env.ORGANISER_PIN) {
  try {
    const match = readFileSync('supabase/functions/.env', 'utf8').match(
      /^\s*ORGANISER_PIN\s*=\s*(\d+)\s*$/m,
    );
    if (match) process.env.ORGANISER_PIN = match[1];
  } catch {
    // No file: the functions use the default PIN.
  }
}

const config = mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      setupFiles: ['./tests/integration/setup.ts'],
      testTimeout: 900000,
    },
  }),
);
// Merging would add the unit tests' patterns; the speed test runs alone.
config.test!.include = ['tests/integration/load.test.ts'];

export default config;
