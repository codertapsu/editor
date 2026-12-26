import { Extension } from '@tiptap/core';
import { skipTrailingNodeMeta } from '@tiptap/extensions';
import { Plugin } from '@tiptap/pm/state';

/**
 * Taking the focus, or losing it, changes nothing in the text.
 *
 * Tiptap writes an empty line after a last block that is no paragraph (a list,
 * a picture), with the first transaction there is, and a focus is one. On a
 * phone, and in Safari, its focus command gives the focus while its own
 * transaction is open, which was one of another document then ("Applying a
 * mismatched transaction"): an editor that took the focus as it opened with
 * such a text was gone. The line comes with the next transaction now, which is
 * the command's own.
 */
export const FocusAlone = Extension.create({
  name: 'zreFocusAlone',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        // Refuses none: it is asked about each before anything is written after it.
        filterTransaction: (transaction) => {
          if (transaction.getMeta('focus') || transaction.getMeta('blur')) {
            transaction.setMeta(skipTrailingNodeMeta, true);
          }

          return true;
        },
      }),
    ];
  },
});
