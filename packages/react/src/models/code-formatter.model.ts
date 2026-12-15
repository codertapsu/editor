import type { CodeFormatResult } from './code-format-result.model.js';

/**
 * Formats a code block's code: what its Beautify button runs.
 * `prettierFormatter`, from `@codertapsu/editor-react/prettier`, is one,
 * built on Prettier.
 */
export interface CodeFormatter {
  /**
   * Whether a code block in this language gets Beautify: the language as the
   * block stores it, '' for plain text. Asked as the toolbar draws, so it
   * must be quick and load nothing.
   */
  canFormat(language: string): boolean;
  /**
   * The code formatted, without a final newline, or why not. It may load
   * what it needs on the first call: the editor says it is working
   * meanwhile, and a rejection reads as the formatter failing to load.
   */
  format(code: string, language: string): Promise<CodeFormatResult>;
}
