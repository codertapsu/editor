/** @type {import("prettier").Config} */
const config = {
  useTabs: false,
  tabWidth: 2,
  trailingComma: 'all',
  singleQuote: true,
  semi: true,
  printWidth: 120,
  bracketSpacing: true,
  bracketSameLine: true,
  arrowParens: 'always',
  endOfLine: 'lf',
  overrides: [
    {
      files: ['**/*.css', '**/*.scss'],
      options: {
        bracketSameLine: false,
        singleQuote: false,
        singleAttributePerLine: true,
      },
    },
  ],
};

module.exports = config;
