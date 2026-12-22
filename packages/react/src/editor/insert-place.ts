import type { Editor } from '@tiptap/core';

import type { InsertPlace } from '../models/insert-place.model.js';

/**
 * Lets go of the place an entry from "+" or "/" was chosen at, when what it
 * needs cannot load (offline, say): from "/", the "/query" typed for it
 * goes, as every "/" command's does, where it is still there as typed; from
 * "+", there is nothing to take out. Nothing is taken out of an editor that
 * takes no edits any more.
 */
export function giveUpPlace(editor: Editor | null, place: InsertPlace): void {
  const range = editor && !editor.isDestroyed && editor.isEditable ? place.range() : null;
  place.stop();
  if (editor && range && range.from < range.to) {
    editor.chain().deleteRange(range).run();
  }
}
