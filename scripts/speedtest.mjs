// npm run speedtest: checks that the local stack is ready for the speed test, then runs it
// (tests/integration/load.test.ts). Plain Node, so it runs the same in PowerShell,
// Command Prompt, and other shells. Run it from the project folder while
// `npm run start:local` runs in another terminal.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { checkStackRunning, libraryToken, stackEnvironment } from './lib/local-stack.mjs';

function fail(message) {
  console.error(`\nSpeed test not started: ${message}\n`);
  process.exit(1);
}

const vitest = path.resolve('node_modules', 'vitest', 'vitest.mjs');
if (!existsSync(vitest)) {
  fail('the project packages are missing. Run "npm install" in the project folder first.');
}

let offered;
try {
  offered = await checkStackRunning();
} catch (error) {
  fail(error.message);
}

try {
  await libraryToken();
} catch {
  fail(
    'the organiser PIN was refused. Set ORGANISER_PIN in supabase/functions/.env to the PIN the app was started with (or leave it out for the default, 1234), then restart "npm run start:local".',
  );
}

if (!offered.includes('practice')) {
  fail(
    'the test events are switched off. Add the line ENABLE_TEST_EVENTS=1 to supabase/functions/.env, restart "npm run start:local", and run "npm run speedtest" again. Take the line out (and restart) when you are done.',
  );
}

console.log(
  `Local stack found at ${stackEnvironment().url}. Starting the speed test (a few minutes).`,
);
const child = spawn(
  process.execPath,
  [vitest, 'run', '--config', 'vitest.speed.config.ts', ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    env: { ...process.env, ORGANISER_PIN: stackEnvironment().organiserPin },
  },
);
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
