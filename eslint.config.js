import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    files: ['src/pipeline/**/*.ts'],
    rules: {
      // The pipeline is pure: no `any`, ever (CLAUDE.md).
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
);
