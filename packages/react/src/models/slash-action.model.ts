import type { InsertAction } from '../mobile/insert-sheet.js';

/** What a "/" item does: what a "+" item does, or open the emoji sheet. */
export type SlashAction = InsertAction | { kind: 'emoji' };
