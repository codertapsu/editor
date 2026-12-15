/**
 * `@codertapsu/editor-react/prettier`: Beautify's formatter, built on
 * Prettier. Lend it as the host's `codeFormatter` and code blocks in
 * JavaScript, JSX, TypeScript, TSX, JSON, CSS, SCSS, Less, HTML, YAML and
 * Markdown get a Beautify button.
 *
 * Prettier is an optional peer of the editor: an app that imports this entry
 * installs it. It loads on the first press, with the plugins for the block's
 * language, so until then this entry adds under a kilobyte to the page.
 */
import { beautify, canBeautify } from './editor/code-beautify.js';
import type { CodeFormatter } from './models/code-formatter.model.js';

export const prettierFormatter: CodeFormatter = {
  canFormat: canBeautify,
  format: beautify,
};
