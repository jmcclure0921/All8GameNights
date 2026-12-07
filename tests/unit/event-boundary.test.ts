// @vitest-environment node
import { ESLint } from 'eslint';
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
