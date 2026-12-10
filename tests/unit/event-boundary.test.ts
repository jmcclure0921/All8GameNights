// @vitest-environment node
import { ESLint } from 'eslint';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: process.cwd() });

async function restrictedImports(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((message) => message.ruleId === 'no-restricted-imports');
}

describe('event type boundary', () => {
  const serverImport = "import { practice } from './_practice/index.ts';\nexport { practice };\n";

  it('refuses imports of a specific event type outside the registries', async () => {
    expect(
      await restrictedImports(
        'supabase/functions/game-nights/example.ts',
        "import { practice } from '../_shared/events/_practice/index.ts';\nexport { practice };\n",
      ),
    ).toHaveLength(1);
    expect(
      await restrictedImports(
        'src/features/tournament/Example.ts',
        "import { plugin } from '../../events/quiz-board/index.tsx';\nexport { plugin };\n",
      ),
    ).toHaveLength(1);
    expect(
      await restrictedImports(
        'src/app/Example.ts',
        "import { testEventPlugins } from '../../tests/fixtures/events/practice/index.tsx';\nexport { testEventPlugins };\n",
      ),
    ).toHaveLength(1);
  });

  it('allows the registries, the shared contract, and a type’s own folder', async () => {
    expect(
      await restrictedImports('supabase/functions/_shared/events/registry.ts', serverImport),
    ).toHaveLength(0);
    expect(
      await restrictedImports(
        'src/events/registry.ts',
        "import { plugin } from './quiz-board/index.tsx';\nexport { plugin };\n",
      ),
    ).toHaveLength(0);
    expect(
      await restrictedImports(
        'supabase/functions/game-nights/example.ts',
        "import { eventPlugin } from '../_shared/events/registry.ts';\nimport { startEvent } from '../_shared/events/engine.ts';\nexport { eventPlugin, startEvent };\n",
      ),
    ).toHaveLength(0);
    expect(
      await restrictedImports(
        'supabase/functions/_shared/events/quiz-board/rules.ts',
        "import { EventError } from '../types.ts';\nimport { score } from './score.ts';\nexport { EventError, score };\n",
      ),
    ).toHaveLength(0);
  });
});

// ---- Event type keys in code -----------------------------------------------------------

const SERVER_EVENTS = 'supabase/functions/_shared/events';
const CLIENT_EVENTS = 'src/events';

/** The keys of every event type folder: each type's `key: '…'` literals. */
function eventTypeKeys(): string[] {
  const keys = new Set<string>();
  for (const folder of readdirSync(SERVER_EVENTS)) {
    const dir = path.join(SERVER_EVENTS, folder);
    if (!statSync(dir).isDirectory()) continue;
    for (const file of filesUnder(dir)) {
      for (const match of readFileSync(file, 'utf8').matchAll(
        /\bkey: (?:[^,\n]*\? )?'([a-z][a-z0-9-]*)'(?: : '([a-z][a-z0-9-]*)')?/g,
      )) {
        keys.add(match[1]);
        if (match[2]) keys.add(match[2]);
      }
    }
  }
  return [...keys];
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.(ts|tsx|mts|js|mjs|css)$/.test(name) ? [full] : [];
  });
}

/** Files that may name an event type: the type folders and the two registries. */
function mayNameTypes(file: string): boolean {
  const normal = file.split(path.sep).join('/');
  return (
    normal === `${SERVER_EVENTS}/registry.ts` ||
    normal === `${CLIENT_EVENTS}/registry.ts` ||
    new RegExp(`^(${SERVER_EVENTS}|${CLIENT_EVENTS})/[^/]+/`).test(normal)
  );
}

describe('event type keys', () => {
  it('finds the keys of the built-in and test event types', () => {
    expect(eventTypeKeys()).toEqual(
      expect.arrayContaining([
        'quiz-board',
        'challenges',
        'host-decides',
        'practice',
        'practice-team',
      ]),
    );
  });

  it('are named only in the type folders and the registries', () => {
    const keys = eventTypeKeys();
    const quoted = new RegExp(`['"\`](${keys.join('|')})['"\`]`);
    const offenders = ['src', 'supabase/functions']
      .flatMap(filesUnder)
      .filter((file) => !mayNameTypes(file))
      .flatMap((file) =>
        readFileSync(file, 'utf8')
          .split(/\r?\n/)
          .map((line, index) => ({ line, at: `${file}:${index + 1}` }))
          .filter(({ line }) => quoted.test(line))
          .map(({ at, line }) => `${at}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });
});
