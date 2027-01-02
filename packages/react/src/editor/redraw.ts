import type { EditorView } from '@tiptap/pm/view';

/**
 * Has the view read its decorations anew: the same state again, and nothing
 * is dispatched. The view puts the selection it knows back on the page as it
 * does so, and hears of a new one only a moment after a key or a finger has
 * moved it. So it is told first, or that move would be undone.
 */
export function redraw(view: EditorView): void {
  view.dom.ownerDocument.dispatchEvent(new Event('selectionchange'));
  // eslint-disable-next-line no-restricted-syntax -- the one place for it
  view.updateState(view.state);
}
