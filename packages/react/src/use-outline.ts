import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { documentHeadings } from './editor/contents.js';
import { createStore, type Store } from './editor/store.js';
import type { OutlineHeading } from './models/outline-heading.model.js';

/**
 * From this width, the editor's own (its root's, not the window's), and with
 * a mouse, the outline is a panel beside the text; narrower, or by touch, a
 * sheet.
 */
export const OUTLINE_PANEL_MIN_WIDTH = 1024;

const NO_HEADINGS: readonly OutlineHeading[] = [];

/** The outline once opened: its panel and sheet, where the reader is, and going to a heading. */
type OutlineViews = typeof import('./outline-chunk.js');

/**
 * The outline's chunk (outline-chunk.ts), loaded the first time the outline
 * opens, since most notes are never outlined, and shared by every editor on
 * the page. One that fails to load is asked for again on the next press.
 */
let outlineChunk: Promise<OutlineViews> | null = null;
function loadOutline(): Promise<OutlineViews> {
  outlineChunk ??= import(/* webpackChunkName: "editor-outline" */ './outline-chunk.js').catch((error: unknown) => {
    outlineChunk = null;
    throw error;
  });

  return outlineChunk;
}

/** Whether two readings of the headings list the same: each level and text, in order. */
export function sameHeadings(a: readonly OutlineHeading[], b: readonly OutlineHeading[]): boolean {
  return a.length === b.length && a.every((heading, i) => heading.level === b[i]?.level && heading.text === b[i]?.text);
}

interface OutlineOptions {
  /** The surface offers the outline (PROFILE_TOOLS) and the editor takes edits now; else nothing is read. */
  enabled: boolean;
  /** A coarse pointer, a finger: the outline is a sheet, whatever the width. */
  coarse: boolean;
  /** Something else may stand beside the text (the comments): the width is told though no outline is offered. */
  measured: boolean;
}

/** Where the person was as More opened (beforeMore), which decides where focus goes after. */
interface Before {
  /** The editor had focus. */
  focused: boolean;
  /**
   * They were editing. On a phone that is typing: the editor focused with
   * the caret in the text and the keyboard up, not a block selected whole,
   * which sent the keyboard away (KeepSelectedMedia's inputmode="none").
   * With a mouse, focus anywhere in the editor, its toolbar too.
   */
  editing: boolean;
}

interface Outline {
  /** For the editor's root: its width decides between the panel and the sheet. */
  rootRef: (element: HTMLElement | null) => void;
  /** Wide enough, with a mouse, for a panel beside the text. */
  wide: boolean;
  /** The document has a heading, so More offers the outline. */
  hasHeadings: boolean;
  /** The panel shows beside the text (the root's zre--outline). */
  panel: boolean;
  /** The sheet is open: the dock makes way, as for every sheet. */
  sheet: boolean;
  /** As More opens, before a phone's keyboard makes way for it: notes whether the person was editing. */
  beforeMore: () => void;
  /** The More entry: the panel shown or hidden on a wide editor with a mouse, else the sheet. */
  choose: () => void;
  /** The headings listed, as they are now: set only when one's level or text changes. */
  headings: Store<readonly OutlineHeading[]>;
  /** The heading marked as where the reader is (aria-current), by its place among them. */
  current: Store<number | null>;
  /** Where each heading starts, as last read: where an entry leads, and the panel marks from. */
  positions: { readonly current: readonly number[] };
  /** The panel and the sheet, from the first time the outline opens: loaded then (loadOutline). */
  views: OutlineViews | null;
  panelGo: (index: number) => void;
  /** The panel's Close; `inside`: focus was in the panel, and goes back to the text. */
  panelClose: (inside: boolean) => void;
  sheetGo: (index: number) => void;
  sheetClose: () => void;
}

/**
 * The outline of the document's headings (More's "Outline"), as the
 * table of contents lists them (outlineEntries), with "Untitled heading" for
 * a heading with no text. On an editor 1024px wide or more, with a mouse, it
 * is a panel at the text's end, sticky as the page scrolls; anywhere else, a
 * sheet. The headings are read once per transaction that changes the
 * document, and the list is told only when a heading's level or text
 * changed: a word typed elsewhere re-renders nothing.
 *
 * Going to a heading first brings it out of whatever hides it: a closed
 * section around it opens, as its own toggle opens it (written, shared,
 * one undo step: a table of contents goes to the section's title instead,
 * which leaves the heading hidden), and a tab not showing is chosen. Then
 * the heading is scrolled to the top.
 * - From the panel, the caret goes to the heading's start and the editor
 *   takes focus.
 * - From the sheet, the caret goes there only if the person was editing as
 *   More opened: on a phone with the keyboard down, it stays down. A tab is
 *   then chosen as a tap on it would, without the selection (showTab), unless
 *   the selection is in that same tabs block, which always shows the
 *   selection's tab: the selection goes to the heading then, focus staying
 *   where it is.
 *
 * While the panel shows, the heading the caret is in is marked, while focus
 * is in the editor or its controls; else the last heading the page has
 * scrolled past. The sheet marks the same as it opens.
 *
 * Until it first opens, only the headings are read: the panel, the sheet
 * and going to a heading (goToHeading) are a chunk of their own, loaded as
 * More first opens the outline, which opens once it has come. Presses while
 * it loads open it once; one whose load fails opens nothing, and the next
 * press asks again.
 */
export function useOutline(editor: Editor | null, options: OutlineOptions): Outline {
  const { enabled, coarse, measured } = options;
  const [headings] = useState(() => createStore<readonly OutlineHeading[]>(NO_HEADINGS));
  const [current] = useState(() => createStore<number | null>(null));
  // Where each heading starts, read with the list: where an entry leads.
  const positions = useRef<readonly number[]>([]);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [wideRoot, setWideRoot] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const before = useRef<Before>({ focused: false, editing: false });
  const [views, setViews] = useState<OutlineViews | null>(null);
  // Read as the chunk comes: the surface may have stopped offering the outline meanwhile.
  const offered = useRef(enabled);
  offered.current = enabled;
  const hasHeadings = useSyncExternalStore(
    headings.subscribe,
    () => headings.get().length > 0,
    () => false,
  );

  useEffect(() => {
    if (!editor || !enabled) {
      positions.current = [];
      headings.set(NO_HEADINGS);
      setPanelOpen(false);
      setSheetOpen(false);

      return undefined;
    }
    let read: ProseMirrorNode | null = null;
    const reread = () => {
      const { doc } = editor.state;
      if (doc === read) {
        return;
      }
      read = doc;
      const found = documentHeadings(doc);
      positions.current = found.map(({ pos }) => pos);
      const next = found.map(({ level, text }) => ({ level, text }));
      if (!sameHeadings(headings.get(), next)) {
        headings.set(next);
      }
    };
    reread();
    // Every transaction, not only `update`: a document the host loads with
    // setContent reports no change, and its headings are new all the same.
    editor.on('transaction', reread);

    return () => {
      editor.off('transaction', reread);
    };
  }, [editor, enabled, headings]);

  // The editor's own width: a page may set it narrower than the window (two
  // columns), and the panel takes its room from it.
  useEffect(() => {
    if (!root || !(enabled || measured) || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setWideRoot(entry.contentRect.width >= OUTLINE_PANEL_MIN_WIDTH);
      }
    });
    observer.observe(root);

    return () => observer.disconnect();
  }, [root, enabled, measured]);

  const wide = wideRoot && !coarse;
  const panel = Boolean(editor) && enabled && wide && panelOpen && views !== null;

  /**
   * Loads the chunk, then opens the outline with `open`, which opens it
   * rather than toggling it: presses while the chunk loads open it once.
   */
  const withViews = (open: (loaded: OutlineViews) => void) => {
    loadOutline().then(
      (loaded) => {
        if (offered.current) {
          setViews(loaded);
          open(loaded);
        }
      },
      () => {
        // Offline, say: nothing opens, and the next press asks again.
      },
    );
  };

  return {
    rootRef: setRoot,
    wide,
    hasHeadings,
    panel,
    sheet: enabled && sheetOpen,
    beforeMore: () => {
      if (!editor) {
        return;
      }
      const focused = editor.view.hasFocus();
      const active = root?.ownerDocument.activeElement ?? null;
      before.current = {
        focused,
        editing: coarse
          ? focused && editor.view.dom.getAttribute('inputmode') !== 'none'
          : focused || Boolean(active && root?.contains(active)),
      };
    },
    choose: () => {
      if (!editor) {
        return;
      }
      const { focused, editing } = before.current;
      // Back where it was, as More gives it back when closed.
      const back = () => {
        if (focused || editing) {
          editor.commands.focus(null, { scrollIntoView: false });
        }
      };
      if (wide && panel) {
        setPanelOpen(false);
        back();

        return;
      }
      withViews((loaded) => {
        if (wide) {
          setPanelOpen(true);
          back();

          return;
        }
        current.set(loaded.currentHeading(editor.view, positions.current, focused));
        setSheetOpen(true);
      });
    },
    headings,
    current,
    positions,
    views,
    panelGo: (index) => {
      if (editor && views) {
        views.goToHeading(editor, index, true);
      }
    },
    panelClose: (inside) => {
      setPanelOpen(false);
      if (inside) {
        editor?.commands.focus(null, { scrollIntoView: false });
      }
    },
    sheetGo: (index) => {
      setSheetOpen(false);
      if (editor && views) {
        views.goToHeading(editor, index, before.current.editing);
      }
    },
    sheetClose: () => {
      setSheetOpen(false);
      // As More closed with nothing chosen: inside the tap, so a phone's keyboard comes back.
      if (before.current.focused || before.current.editing) {
        editor?.commands.focus();
      }
    },
  };
}
