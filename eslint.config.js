import tseslint from 'typescript-eslint';

const processEnv = {
  selector: 'MemberExpression[object.name="process"][property.name="env"]',
  message: 'Read process.env only in config/, once at startup.',
};

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/.astro/**', '**/coverage/**'],
  },
  {
    files: ['**/*.{ts,tsx,mjs}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'max-lines-per-function': ['warn', { max: 40, skipBlankLines: true, skipComments: true }],
      'max-lines': ['warn', { max: 300, skipBlankLines: true, skipComments: true }],
      'no-restricted-syntax': ['warn', processEnv],
    },
  },
  {
    files: ['**/domain/**/*.{ts,tsx}', '**/application/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-explicit-any': 'error' },
  },
  {
    files: [
      '**/config/**/*.{ts,tsx}',
      'modules/annotation/src/lib/config.ts',
      '**/*.{test,spec}.ts',
      '**/test/**',
      'scripts/**',
      '**/*.config.{mjs,ts}',
    ],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
