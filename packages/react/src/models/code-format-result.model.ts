/**
 * A code formatter's answer: the formatted code, or why there is none. The
 * language is not one it formats, the code is too long, the formatter could
 * not load (offline, say), or the code does not parse.
 */
export type CodeFormatResult = { code: string } | { failed: 'unsupported' | 'too-long' | 'unavailable' | 'unparsable' };
