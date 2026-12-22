import type { Editor } from '@tiptap/core';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import type { DockPlacement } from './mobile/keyboard-dock.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type FindCode = typeof import('./find-bar.js');

/**
 * The find bar's code (find-bar.tsx): a chunk of its own, loaded the first
 * time the bar opens, or once Find is a press away. One promise for every
 * editor on the page, forgotten if it fails, so the next time the bar is
 * asked for it is asked for again. What has loaded is kept for the page.
 * Named for webpack, as the other tools' chunks are.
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
   * Find is a press away (More options is open): its code comes now, so that
   * the press opens the bar at once, and on iOS its field takes focus, and
   * the keyboard comes up, only inside that tap.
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
 * options. Its code loads the first time it opens, or as More options
 * opens; a bar whose code cannot load as it opens stays closed, the editor's
 * notice says so, and the next press asks for it again. Closed, it gives the
 * editor focus back itself.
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
      // Offline, say, or an old page after an update: Mod-F was the editor's, so the person is told.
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
