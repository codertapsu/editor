import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';

import type { FindMatch, FindSession } from './find-session.js';
import { undoState } from './y-keys.js';

/**
 * `match` replaced with `text` in `tr`, as typing over it would: the text
 * takes the marks of the match's first character, whatever comes after it.
 * An empty `text` deletes the match.
 */
function replaceIn(tr: Transaction, match: FindMatch, text: string): void {
  tr.setStoredMarks(tr.doc.nodeAt(match.from)?.marks ?? []);
  tr.insertText(text, match.from, match.to);
}

/**
 * A replace as its own undo step: closed off before (ProseMirror's history,
 * or on a live note Yjs's undo manager), so Undo takes back the replace
 * alone and not the typing just before it, and after it, on a live note.
 */
function dispatchApart(editor: Editor, tr: Transaction): void {
  undoState(editor.state)?.undoManager.stopCapturing();
  editor.view.dispatch(closeHistory(tr));
  undoState(editor.state)?.undoManager.stopCapturing();
}

/**
 * The current match replaced with `text`, then the next match gone to, from
 * the end of the replacement on, so a replacement that holds what is looked
 * for is never found again. A current match never shown (in a closed
 * section, a tab not shown, on a slide swiped away from) is gone to first,
 * and replaced on the next press: nothing changes that the person has not
 * seen. One in a chip is passed over: its words are its target's, a person's
 * name say, not the note's to change. False when nothing was replaced, or the
 * editor takes no edits.
 */
export function replaceCurrent(editor: Editor, session: FindSession, text: string): boolean {
  const match = session.current();
  if (!match || !editor.isEditable || session.reveal()) {
    return false;
  }
  if (match.chip) {
    session.next();

    return false;
  }
  const tr = editor.state.tr;
  replaceIn(tr, match, text);
  dispatchApart(editor, tr);
  session.goFrom(match.from + text.length);

  return true;
}

/**
 * Every match replaced with `text` in one change, so one Undo takes them all
 * back, but those in a chip: the last first, so each one before it is still
 * where it was found.
 * The highlights go first: the change would move each one through each of
 * its steps, only for them to be drawn again for what is left. How many were
 * replaced; none while the editor takes no edits.
 */
export function replaceAll(editor: Editor, session: FindSession, text: string): number {
  const matches = session.matches().filter((match) => !match.chip);
  if (matches.length === 0 || !editor.isEditable) {
    return 0;
  }
  const tr = editor.state.tr;
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    replaceIn(tr, matches[index]!, text);
  }
  session.clear();
  dispatchApart(editor, tr);
  // Found again at once, so the bar says what is left now, not a moment later.
  session.matches();

  return matches.length;
}
