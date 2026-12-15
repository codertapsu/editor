---
'@codertapsu/editor-react': minor
---

Beautify takes its formatter from the host, and Prettier is an optional peer. A code block gets Beautify only when the host lends a `codeFormatter`. For Beautify as before, lend `prettierFormatter` from the new `@codertapsu/editor-react/prettier` entry and install `prettier` 3; any `CodeFormatter` (`canFormat(language)`, `format(code, language)`) will do. An app that lends none ships no Prettier and builds without it.
