import type { AnyExtension, Node as TiptapNode } from '@tiptap/core';
import type { DetailsOptions } from '@tiptap/extension-details';

import { toggleDetailsAt } from './details.js';
import { setAttr } from './islands.js';
import { onLanguageChange } from './language.js';

/** A section toggle's names, in the editor's language. */
interface ToggleWords {
  /** While the section is closed. */
  show: string;
  /** While it is open. */
  hide: string;
}

/** The toggle's class: its look is the stylesheet's (scss/editor.scss). */
const TOGGLE = 'zre-details__toggle';

/**
 * What the toggle says: whether the section is open (aria-expanded) and what
 * pressing it does (its name). An island in the editable text, as the
 * editor's other controls are; empty, its ▸ drawn by CSS, so a browser's own
 * edit next to it (Android's Backspace) finds no words to carry into the note.
 */
function sayState(toggle: HTMLButtonElement, open: boolean, words: () => ToggleWords): void {
  if (!toggle.classList.contains(TOGGLE)) {
    toggle.classList.add(TOGGLE);
    toggle.setAttribute('contenteditable', 'false');
  }
  const { show, hide } = words();
  setAttr(toggle, 'aria-expanded', String(open));
  setAttr(toggle, 'aria-label', open ? hide : show);
}

/**
 * Tiptap's collapsible section (editor-core's Details, `persist: true`) with
 * a toggle that says what it does and keeps the caret and the keyboard as they
 * were. Tiptap draws the toggle and keeps it in step with the section, the
 * open class and the hidden content included; this adds:
 *
 * - an open section drawn open at once (openWithoutDelay). Tiptap's default
 *   opens it a tick after drawing it, and the browser paints it shut in
 *   between: for a frame as the note loads and as a section is added, longer
 *   on a slow phone, its ▾ turning as it opens and the text below it jumping;
 * - its state and name (renderToggleButton, which Tiptap calls as it draws the
 *   section and on each change of `open`: one made here, a collaborator's, an
 *   undo), and the name again on a language change;
 * - a press that moves neither focus nor caret, as the dock's buttons;
 * - its click, in an editor that may be edited now: toggleDetailsAt, the
 *   dock's own toggle, in place of Tiptap's. Tiptap's puts the selection back
 *   where it was, so closing a section the caret is in left it in content now
 *   hidden, and it focuses the editor, which brings a phone's keyboard up and
 *   takes a keyboard user's focus off the button. Both write the same `open`
 *   (stored, shared, one undo step), which IntoBlockKeys reads too. In an
 *   editor that may not be edited (a viewer, a note before it syncs),
 *   Tiptap's own click opens and closes the section on that screen only;
 * - its own events: a key on the focused toggle presses it and never reaches
 *   the editor's keymap (stopEvent), so Enter or Space opens or closes the
 *   section once, and splits no line and types no space where the caret was.
 *
 * It stays in the tab order, as a to-do's box does: on a computer there is
 * no dock, and it is the keyboard's way to open a section.
 */
export function withDetailsToggle(details: AnyExtension, words: () => ToggleWords): AnyExtension {
  return (details as TiptapNode<DetailsOptions>)
    .configure({
      openWithoutDelay: true,
      renderToggleButton: ({ element, isOpen }) => sayState(element, isOpen, words),
    })
    .extend({
      addNodeView() {
        const draw = this.parent?.();
        if (!draw) {
          return null;
        }
        const openClass = this.options.openClassName;

        return (props) => {
          const view = draw(props);
          const dom = view.dom as HTMLElement;
          const toggle = dom.querySelector<HTMLButtonElement>(`:scope > button.${TOGGLE}`);
          if (!toggle) {
            return view;
          }
          const keepFocus = (event: Event) => event.preventDefault();
          toggle.addEventListener('pointerdown', keepFocus);
          toggle.addEventListener('mousedown', keepFocus);
          // In the capture phase, on the section: before the click reaches the
          // toggle, whose listener is Tiptap's. Stopped here, it never gets
          // there (whatever order a browser runs a target's own listeners in).
          const onClick = (event: MouseEvent) => {
            if (!(event.target instanceof Node) || !toggle.contains(event.target)) {
              return;
            }
            // Handled: not a tap for the editor's plugins to look into.
            event.preventDefault();
            if (!props.editor.isEditable) {
              return;
            }
            event.stopPropagation();
            const pos = props.getPos();
            if (typeof pos === 'number') {
              toggleDetailsAt(pos, 'moved')(props.view.state, (tr) => props.view.dispatch(tr));
            }
          };
          dom.addEventListener('click', onClick, true);
          const stopLanguage = onLanguageChange(props.view, () =>
            sayState(toggle, dom.classList.contains(openClass), words),
          );

          return {
            ...view,
            stopEvent: (event: Event) => event.target instanceof Node && toggle.contains(event.target),
            destroy: () => {
              view.destroy?.();
              dom.removeEventListener('click', onClick, true);
              stopLanguage();
            },
          };
        };
      },
    });
}
