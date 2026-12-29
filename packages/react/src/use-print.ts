import { richContentTexts } from '@codertapsu/editor-render';
import type { Editor } from '@tiptap/react';
import { type RefObject, useRef } from 'react';

import type { EditorHost } from './models/editor-host.model.js';
import type { EditorPrint } from './models/editor-print.model.js';
import type { MoreItem } from './models/more-item.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

interface PrintOptions {
  /** The host's print (EditorHost.print); null where it lends none, or this surface offers none. */
  lend: EditorPrint | null;
  /** The document's name (EditorHost.title). */
  title: (() => string | null | undefined) | undefined;
  /** What knows the pictures under its chips (EditorHost.references). */
  references: EditorHost['references'];
  /** A coarse pointer: the keyboard stays down. */
  touch: boolean;
  /** The notice under the editor: what could not be printed is said there. */
  say: (text: string) => void;
  translate: RefObject<EditorTranslate>;
}

/** What the editor's root needs to print the document. */
interface Print {
  /** More options' entry; null where nothing prints. */
  item: MoreItem | null;
  /** The handle's print: the same from the host's own menu; false where nothing prints. */
  print: () => boolean;
}

/**
 * "Print or save as PDF" (EditorHost.print), in a note's More options and
 * from the host's own menu (the handle's print), also while the editor takes
 * no edits: the document as it is now, drawn as the read view draws it on
 * paper (editor-render's print, a chunk of its own, loaded as it is asked
 * for). Where that or what the host brings in cannot load, the notice says
 * so, and the next press tries again.
 */
export function usePrint(editor: Editor | null, options: PrintOptions): Print {
  const latest = useRef(options);
  latest.current = options;

  const print = () => {
    const { lend, say, translate } = latest.current;
    if (!lend || !editor || editor.isDestroyed) {
      return false;
    }
    void Promise.all([
      import(/* webpackChunkName: "editor-print" */ '@codertapsu/editor-render/print'),
      // A host that throws, rather than rejects, fails the same way.
      Promise.resolve().then(lend),
    ])
      .then(([{ printRichContent }]) =>
        editor.isDestroyed
          ? undefined
          : printRichContent(editor.getJSON(), {
              title: latest.current.title?.()?.trim(),
              texts: richContentTexts(translate.current),
              references: latest.current.references,
            }),
      )
      .catch(() =>
        say(translate.current('rich-editor.print-failed', "Couldn't print. Check your connection and try again.")),
      );

    return true;
  };

  return {
    item: options.lend
      ? {
          id: 'print',
          label: options.translate.current('rich-editor.print', 'Print or save as PDF'),
          icon: 'print',
          run: () => {
            // With a mouse, the editor takes focus back, as when More options closes.
            if (editor && !editor.isDestroyed && !latest.current.touch) {
              editor.commands.focus();
            }
            print();
          },
        }
      : null,
    print,
  };
}
