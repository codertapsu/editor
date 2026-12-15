import type { EditorView } from '@tiptap/pm/view';

/** Sent on the editor's own element, so it reaches that editor's views only; it does not bubble. */
const LANGUAGE_CHANGE = 'zre-language';

/**
 * Has the editor say its words again in a new language, at once rather than
 * at the next edit: its node views drawn once with their words (a video's
 * button, an embed's play button, a table of contents) hear it through
 * onLanguageChange; the words in decorations (placeholders, an untitled
 * tab's name) are drawn again with a transaction that sets the selection
 * where it is, as Tiptap's placeholders are worked out again only when the
 * document or the selection is set. It has no steps: no change, no undo
 * step, nothing for collaborators. Not mid-composition, which a view update
 * could cut into: the composition's own transactions draw them then.
 */
export function languageChanged(view: EditorView): void {
  view.dom.dispatchEvent(new Event(LANGUAGE_CHANGE));
  if (!view.composing) {
    const { tr } = view.state;
    view.dispatch(tr.setSelection(tr.selection).setMeta('addToHistory', false));
  }
}

/** Calls `redraw` on each language change in `view`, until the function it returns is called. */
export function onLanguageChange(view: EditorView, redraw: () => void): () => void {
  view.dom.addEventListener(LANGUAGE_CHANGE, redraw);

  return () => view.dom.removeEventListener(LANGUAGE_CHANGE, redraw);
}
