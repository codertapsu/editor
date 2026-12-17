# @codertapsu/editor-react

## 0.5.1

### Patch Changes

- Updated dependencies [d4406b8]
  - @codertapsu/editor-render@0.5.1
  - @codertapsu/editor-core@0.5.1

## 0.5.0

### Minor Changes

- 4d1ee8f: Beautify takes its formatter from the host, and Prettier is an optional peer. A code block gets Beautify only when the host lends a `codeFormatter`. For Beautify as before, lend `prettierFormatter` from the new `@codertapsu/editor-react/prettier` entry and install `prettier` 3; any `CodeFormatter` (`canFormat(language)`, `format(code, language)`) will do. An app that lends none ships no Prettier and builds without it.

### Patch Changes

- @codertapsu/editor-core@0.5.0
  - @codertapsu/editor-render@0.5.0

## 0.4.0

### Minor Changes

- aee3864: First release: the editor. `RichEditor` for React 18 and 19, and `mountEditor` for any other page, styled by `editor.css`; `@codertapsu/editor-react/collab` adds shared documents through Yjs. The stylesheet draws the same whether or not the page has a CSS reset.

### Patch Changes

- Updated dependencies [aee3864]
- Updated dependencies [aee3864]
  - @codertapsu/editor-core@0.4.0
  - @codertapsu/editor-render@0.4.0
