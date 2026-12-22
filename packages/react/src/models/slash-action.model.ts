import type { InsertAction } from '../mobile/insert-sheet.js';

/** What a "/" item does: what a "+" item does, or open the emoji sheet, or AI help on the whole text. */
export type SlashAction = InsertAction | { kind: 'emoji' } | { kind: 'ai' };
