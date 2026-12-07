import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'node_modules/', 'supabase/.temp/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // The app is served over plain HTTP on a home network, which is not a secure context:
    // these browser APIs are missing on guests' phones there.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'crypto',
          property: 'subtle',
          message: 'Unavailable over LAN HTTP. Use sha256Hex from src/lib/sha256.ts.',
        },
        {
          object: 'crypto',
          property: 'randomUUID',
          message: 'Unavailable over LAN HTTP. Use randomId from src/lib/device.ts.',
        },
        {
          object: 'navigator',
          property: 'clipboard',
          message: 'Unavailable over LAN HTTP. Offer a manual copy fallback.',
        },
        {
          object: 'navigator',
          property: 'wakeLock',
          message: 'Unavailable over LAN HTTP. Nothing may depend on keeping phones awake.',
        },
      ],
    },
  },
  {
    // An event type is two folders (server rules and client screens) that only the two
    // registries may import, so adding one never means changing anything else. A type's
    // own folder and its tests may import it.
    files: ['**/*.{ts,tsx,js,mjs}'],
    ignores: [
      'supabase/functions/_shared/events/registry.ts',
      'src/events/registry.ts',
      'supabase/functions/_shared/events/*/**',
      'src/events/*/**',
      'tests/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              // Any path into a folder under an `events` directory: a specific type.
              regex: '(^|/)events/[^/]+/',
              message:
                'Only the event registries may import a specific event type. Look it up through the registry instead.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
