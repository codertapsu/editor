// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Files that belong to a package's tsconfig, so rules that need types can run on them.
const typed = ['packages/*/src/**/*.{ts,tsx}', 'packages/core/test/**/*.ts', 'testing/**/*.ts'];

export default defineConfig(
  // What a build, or a run of the browser tests, leaves: a run also deletes it while lint may be reading.
  globalIgnores(['**/dist/', '**/coverage/', '**/test-results/', '**/playwright-report/']),
  js.configs.recommended,
  // Prettier owns formatting. Placed before our rules so the `curly` below stays on: it turns
  // `curly` off, which can't fight Prettier with "all".
  prettier,
  {
    files: ['**/*.{ts,mts,cts,tsx}'],
    extends: [tseslint.configs.recommended, tseslint.configs.stylistic],
    rules: {
      curly: ['error', 'all'],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: typed,
    languageOptions: {
      parserOptions: {
        project: ['packages/core/tsconfig.json', 'packages/render/tsconfig.json', 'packages/react/tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // A missed `await` must be deliberate: mark fire-and-forget calls with `void`.
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  {
    files: ['packages/react/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    rules: {
      // Deliberate patterns, kept while React 18 is supported (it has no useEffectEvent): the editor
      // keeps its latest props and callbacks in refs during render, and a sheet resets its state in an
      // effect when it opens. Neither package is built with the React Compiler, which these rules serve.
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    files: ['packages/react/src/**/*.{ts,tsx}'],
    ignores: ['**/*.spec.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='updateState']",
          message: 'Use redraw(view): this alone undoes a selection the browser has just moved.',
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}', '**/*.config.{ts,mts}'],
    languageOptions: { globals: globals.node },
  },
  {
    // The consumer projects' pages.
    files: ['consumers/*/src/**'],
    languageOptions: { globals: globals.browser },
  },
  {
    // The playground's pages.
    files: ['apps/playground/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    languageOptions: { globals: globals.browser },
  },
  {
    // The playground's service worker, which serves its uploads.
    files: ['apps/playground/public/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
);
