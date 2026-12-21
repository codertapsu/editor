import { CALLOUT_VARIANTS, PALETTE } from '@codertapsu/editor-core';

import { VARIANTS } from '../mobile/callout-row.js';
import { NAMES } from '../mobile/color-sheet.js';
import { ALIGNMENTS } from '../mobile/keyboard-dock.js';
import { EN } from './en.js';

// The editor ships no table of its English: what it says in English is what
// each call passes beside its key, which catalog.spec.ts checks against
// en.ts where both are written out. A key the code builds from a value
// (`rich-editor.color-${token}`) takes its English from a table beside the
// call, or from a template; catalog.spec.ts checks that each such call does
// so through one of those below, and this checks what they give.

/** Each key built from a value, with the English its call passes. */
const built: readonly [string, string][] = [
  ...ALIGNMENTS.map(({ value, label }): [string, string] => [`rich-editor.align-${value}`, label]),
  ...CALLOUT_VARIANTS.map((value): [string, string] => [`rich-editor.callout-${value}`, VARIANTS[value].label]),
  ...PALETTE.map((token): [string, string] => [`rich-editor.color-${token}`, NAMES[token]]),
  // keyboard-dock.tsx and block-types.ts write `Heading ${level}`.
  ...[1, 2, 3].map((level): [string, string] => [`rich-editor.heading-${level}`, `Heading ${level}`]),
];

describe('the English passed with each key built from a value', () => {
  it("is the catalog's", () => {
    const english: Readonly<Record<string, string>> = EN;

    expect(built.filter(([key, text]) => english[key] !== text)).toEqual([]);
    expect(built.length).toBe(ALIGNMENTS.length + CALLOUT_VARIANTS.length + PALETTE.length + 3);
  });
});
