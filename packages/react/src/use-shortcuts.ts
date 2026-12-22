import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';

import { addEditorWords } from './rich-editor-i18n.js';

/** The shortcuts once opened: the table, the keyboard's list and the typing tips. */
type ShortcutsViews = typeof import('./shortcuts-chunk.js');

/**
 * The shortcuts' chunk (shortcuts-chunk.ts), loaded the first time they
 * open, since most people never open them, and shared by every editor on the
 * page, with the Vietnamese only they say, which is added to the editor's
 * words as it comes (addEditorWords). One that fails to load is asked for
 * again on the next press.
 */
let shortcutsChunk: Promise<ShortcutsViews> | null = null;
function loadShortcuts(): Promise<ShortcutsViews> {
  shortcutsChunk ??= import(/* webpackChunkName: "editor-shortcuts" */ './shortcuts-chunk.js').then(
    (views) => {
      addEditorWords(views.SHORTCUTS_VI);

      return views;
    },
    (error: unknown) => {
      shortcutsChunk = null;
      throw error;
    },
  );

  return shortcutsChunk;
}

interface ShortcutsOptions {
  /** The surface offers them (PROFILE_TOOLS) and the editor takes edits now. */
  enabled: boolean;
  /** A coarse pointer, a finger: More offers the typing tips rather than the keys. */
  coarse: boolean;
}

interface Shortcuts {
  /** The surface offers them now: More lists them. */
  offered: boolean;
  /** Which list is open: the keyboard's shortcuts, or the typing tips. */
  sheet: 'keys' | 'tips' | null;
  /** The two lists, from the first time either opens: loaded then (loadShortcuts). */
  views: ShortcutsViews | null;
  /** More's entry: the keyboard's shortcuts with a mouse, the typing tips by touch. */
  show: () => void;
  /** Mod-/ (ShortcutsKey): the keyboard's shortcuts; false where not offered, which leaves the key alone. */
  fromKey: () => boolean;
  /** Close, Escape or a tap outside: the editor takes focus back, as it does when More closes. */
  close: () => void;
}

/**
 * The lists of shortcuts (More's "Keyboard shortcuts" and "Typing tips"):
 * EDITOR_SHORTCUTS, in a sheet each. With a mouse, More offers every
 * shortcut, which a search filters; by touch, the typing tips, the typed
 * shortcuts only, each with an example, since a phone's keyboard has no
 * chords. Mod-/ opens the keyboard's list from the text on any device, a
 * keyboard being at hand when it is pressed.
 *
 * Both lists, and the table with the shortcuts' names, are a chunk of their
 * own, loaded the first time either opens, which it then does. Presses
 * while it loads open it once; one whose load fails opens nothing, and the
 * next press asks again.
 */
export function useShortcuts(editor: Editor | null, options: ShortcutsOptions): Shortcuts {
  const { enabled, coarse } = options;
  const [sheet, setSheet] = useState<'keys' | 'tips' | null>(null);
  const [views, setViews] = useState<ShortcutsViews | null>(null);
  // Read as the chunk comes: the surface may have stopped offering them meanwhile.
  const offered = useRef(enabled);
  offered.current = enabled;

  useEffect(() => {
    if (!enabled) {
      setSheet(null);
    }
  }, [enabled]);

  /** Loads the chunk, then opens `list`. */
  const open = (list: 'keys' | 'tips') => {
    loadShortcuts().then(
      (loaded) => {
        if (offered.current) {
          setViews(loaded);
          setSheet(list);
        }
      },
      () => {
        // Offline, say: nothing opens, and the next press asks again.
      },
    );
  };

  return {
    offered: enabled,
    sheet: enabled ? sheet : null,
    views,
    show: () => open(coarse ? 'tips' : 'keys'),
    fromKey: () => {
      if (!enabled) {
        return false;
      }
      open('keys');

      return true;
    },
    close: () => {
      setSheet(null);
      editor?.commands.focus();
    },
  };
}
