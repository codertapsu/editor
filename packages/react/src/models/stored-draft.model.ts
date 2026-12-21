import type { JSONContent } from '@tiptap/core';

/** A draft as it is kept: the document, and when it was last saved (ms since the epoch). */
export interface StoredDraft {
  at: number;
  doc: JSONContent;
}
