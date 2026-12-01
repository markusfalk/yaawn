import eslint from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  eslintConfigPrettier,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // After eslintConfigPrettier on purpose: prettier turns "quotes" off, this
    // re-enables it so all JS/TS files must use single quotes. The base rule
    // covers TS too — typescript-eslint v8 removed its quotes extension rule.
    files: ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'],
    rules: {
      quotes: ['error', 'single', { avoidEscape: true }],
    },
  },
  {
    ignores: [
      'node_modules/',
      '.agents/',
      '.yaawn/',
      // Lint only the published agents payload, the installer and the package-root tests — what tsconfig.json type-checks.
      'packages/*',
      '!packages/workflow/',
      'packages/workflow/*',
      '!packages/workflow/agents/',
      '!packages/workflow/cli/',
      '!packages/workflow/issue-templates.test.ts',
      '!packages/workflow/shipped-surfaces.test.ts',
      'docs/',
      'tmp/',
    ],
  },
);
