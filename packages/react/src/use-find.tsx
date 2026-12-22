import type { Editor } from '@tiptap/core';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { focusFree } from './focus-free.js';
import type { DockPlacement } from './mobile/keyboard-dock.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type FindCode = typeof import('./find-bar.js');

/**
 * The find bar's code (find-bar.tsx): a chunk of its own, loaded the first
 * time the bar opens, or once Find is a press or a chord away. One promise
 * for every editor on the page, forgotten if it fails, so the next time the
 * bar is asked for it is asked for again. What has loaded is kept for the
 * page. Named for webpack, as the other tools' chunks are.
 */
let findCode: Promise<FindCode> | null = null;
let findLoaded: FindCode | null = null;
function loadFind(): Promise<FindCode> {
  findCode ??= import(/* webpackChunkName: "editor-find" */ './find-bar.js').then(
    (module) => (findLoaded = module),
    (error: unknown) => {
      findCode = null;
      throw error;
    },
  );

  return findCode;
}

interface FindOptions {
  /** The surface offers find (ProfileTools.find): else the bar never opens, and Mod-F stays the browser's. */
  enabled: boolean;
  /** The dock's place, which the bar takes while it is open. */
  placement: DockPlacement;
  /** The editor takes edits: the bar offers Replace. */
  editable: boolean;
  /**
   * Find is a press or a chord away: More options is open, or the text has
   * focus with a mouse, where Mod-F opens the bar. Its code comes now, so
   * that the press opens the bar at once (on iOS its field takes focus, and
   * the keyboard comes up, only inside that tap), and what is typed after
   * Mod-F goes into its field.
   */
  near: boolean;
  /** The editor's notice: what Replace all did, with Undo, or that the bar's code could not load. */
  notify: (notice: EditorNotice) => void;
  translate: EditorTranslate;
}

interface Find {
  /** Opens the bar, or takes focus back to it (Mod-F, Find in More options); false where the surface has no find. */
  open: () => boolean;
  /** The bar, in the dock's place: once it is open and its code has come; null otherwise. */
  bar: ReactNode;
  /** How much of the bottom of the screen the bar covers on the keyboard, for what rides above it. */
  cover: number;
}

/**
 * The find bar of `editor` (FindBar), opened by Mod-F or Find in More
 * options. Its code loads the first time it opens, or as Find comes near
 * (`near`). Mod-F before it came lets go of the text's focus while it is on
 * its way: what is typed meanwhile would go into the note, over the
 * selection the bar is to look for, where it now goes nowhere, and the bar
 * opens with the selection's text all the same. A bar whose code cannot load
 * as it opens stays closed, the editor's notice says so, the editor takes
 * focus back unless something else took it meanwhile (focusFree), and the
 * next press asks for it again. Closed, it gives the editor focus back
 * itself.
 */
export function useFind(editor: Editor | null, options: FindOptions): Find {
  const [open, setOpen] = useState(false);
  // Each time it is asked for: its field takes focus again, with the selection's text.
  const [asked, setAsked] = useState(0);
  const [cover, setCover] = useState(0);
  // The bar's code came in: drawn again, with it.
  const [, arrived] = useState(0);
  const enabled = useRef(options.enabled);
  enabled.current = options.enabled;
  const latest = useRef(options);
  latest.current = options;
  const editorNow = useRef(editor);
  editorNow.current = editor;

  useEffect(() => {
    if (options.near && options.enabled && !findLoaded) {
      loadFind().catch(() => undefined);
    }
  }, [options.near, options.enabled]);

  useEffect(() => {
    if (!open || findLoaded) {
      return undefined;
    }
    let live = true;
    loadFind().then(
      () => live && arrived((count) => count + 1),
      // Offline, say, or an old page after an update: Mod-F was the editor's,
      // so the person is told, and the text has the focus it let go of back,
      // unless they went on to something else meanwhile, which keeps it.
      () => {
        if (live) {
          setOpen(false);
          latest.current.notify({
            text: latest.current.translate(
              'rich-editor.find-unavailable',
              "Couldn't load Find. Check your connection and try again.",
            ),
            undo: false,
          });
          const text = editorNow.current;
          if (text && !text.isDestroyed && focusFree(text.view.dom)) {
            text.commands.focus();
          }
        }
      },
    );

    return () => {
      live = false;
    };
  }, [open]);

  const openBar = useCallback(() => {
    if (!enabled.current) {
      return false;
    }
    // The bar's code not in yet: the text lets go of focus now, inside the
    // chord, so that what is typed for the bar while it comes goes nowhere,
    // not into the note. The page's selection goes too, as Safari leaves a
    // caret in the text after a blur; the editor keeps its own, which the
    // bar looks for, and puts it back with focus.
    const text = editorNow.current;
    if (!findLoaded && text && !text.isDestroyed && text.view.hasFocus()) {
      (text.view.dom as HTMLElement).blur();
      text.view.dom.ownerDocument.getSelection()?.removeAllRanges();
    }
    setOpen(true);
    setAsked((count) => count + 1);

    return true;
  }, []);
  const close = useCallback(() => setOpen(false), []);

  const Bar = findLoaded?.FindBar;
  const bar =
    open && options.enabled && editor && Bar ? (
      <Bar
        editor={editor}
        asked={asked}
        placement={options.placement}
        editable={options.editable}
        notify={options.notify}
        onCover={setCover}
        onClose={close}
        translate={options.translate}
      />
    ) : null;

  return { open: openBar, bar, cover: bar ? cover : 0 };
}
