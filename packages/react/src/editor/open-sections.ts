import type { ResolvedPos } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';

/** The toggle of the section around `$pos` at `depth`, if `$pos` is in its content (hidden while it is closed). */
export function sectionToggle(view: EditorView, $pos: ResolvedPos, depth: number): HTMLButtonElement | null {
  if ($pos.node(depth).type.name !== 'details' || $pos.node(depth + 1).type.name !== 'detailsContent') {
    return null;
  }
  const section = view.nodeDOM($pos.before(depth));

  return section instanceof HTMLElement
    ? section.querySelector<HTMLButtonElement>(':scope > button.zre-details__toggle')
    : null;
}

export const closed = (toggle: HTMLButtonElement | null): toggle is HTMLButtonElement =>
  toggle?.getAttribute('aria-expanded') === 'false';

/**
 * Opens the closed sections around `pos`. In an editor that takes edits, as
 * one change of their `open`, stored and shared as a press on a toggle is, so
 * a collaborator sees them open too; but as no step of anyone's Undo, which
 * after a Replace takes back the replacement first. In one that takes none,
 * as a press on each toggle there does, outermost first: on this screen only.
 */
export function openSectionsAround(view: EditorView, pos: number): void {
  const $pos = view.state.doc.resolve(pos);
  const { tr } = view.state;
  for (let depth = 1; depth < $pos.depth; depth += 1) {
    // Looked up again each time: a section opened above may draw anew.
    const toggle = sectionToggle(view, $pos, depth);
    if (!closed(toggle)) {
      continue;
    }
    if (view.editable) {
      tr.setNodeMarkup($pos.before(depth), undefined, { ...$pos.node(depth).attrs, open: true });
    } else {
      toggle.click();
    }
  }
  if (tr.docChanged) {
    // Yjs's undo manager (y-tiptap) leaves it out too.
    view.dispatch(tr.setMeta('addToHistory', false));
  }
}
