import { isiOS } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

/** What stands in for the chip until the key has deleted it: a letter no keyboard makes another of. */
const STAND_IN = '.';
/** How long the key may take, in milliseconds: iOS deletes a while after the page has heard of the press. */
export const KEY_TAKES = 400;

/** Where the stand-in is. */
const standIn = new PluginKey<number | null>('zreChipBackspace');

/**
 * Backspace right after a chip, on an iPhone and an iPad.
 *
 * ProseMirror takes a chip out itself, and the browser is kept from the key.
 * iOS's keyboard never learns what became of the text: it takes one letter
 * off the words it knows before the caret, the chip's name among them, and
 * goes on from there. With Telex the next letter may then be a tone on that
 * name: "x" after "Lan" was deleted made it "ã", and took the line before
 * along.
 *
 * So the chip makes way for one letter, and that one the key deletes by
 * itself, as it does any: after a deletion of its own the keyboard reads the
 * text anew. One step to Undo. Where the key deletes nothing after all, the
 * letter goes all the same.
 */
export function chipBackspace(): Plugin<number | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return new Plugin<number | null>({
    key: standIn,
    state: {
      init: () => null,
      apply: (tr, before) => {
        const at = (tr.getMeta(standIn) as number | undefined) ?? before;
        if (at === null || at !== before) {
          return at;
        }
        const from = tr.mapping.map(at, 1);

        return tr.mapping.map(at + STAND_IN.length, -1) > from ? from : null;
      },
    },
    props: {
      handleDOMEvents: {
        keydown: (view, event) => {
          const { selection, tr } = view.state;
          const chip = selection.empty ? selection.$from.nodeBefore : null;
          const alone = event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey;
          if (!alone || chip?.type.name !== 'mention' || event.isComposing || !view.editable || !isiOS()) {
            return false;
          }
          const at = selection.from - chip.nodeSize;
          view.dispatch(tr.insertText(STAND_IN, at, selection.from).setMeta(standIn, at));
          clearTimeout(timer);
          timer = setTimeout(() => {
            const left = view.isDestroyed ? null : standIn.getState(view.state);
            if (typeof left === 'number') {
              view.dispatch(view.state.tr.delete(left, left + STAND_IN.length));
            }
          }, KEY_TAKES);

          // The key goes on, to the browser.
          return false;
        },
      },
    },
    view: () => ({ destroy: () => clearTimeout(timer) }),
  });
}
