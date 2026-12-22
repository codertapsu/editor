import { textLanguage } from '@codertapsu/editor-render';
import type { Editor } from '@tiptap/core';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CountsFooter } from './counts-footer.js';
import { createCounts } from './editor/counts.js';
import { docCounts } from './editor/doc-counts.js';
import { useEditorHost } from './editor-host.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type InfoCode = typeof import('./mobile/counts-sheet.js');

/**
 * The Info sheet's code (counts-sheet.tsx): a chunk of its own, loaded the
 * first time Info opens, as only a tap opens it. One promise for every
 * editor on the page, forgotten if it fails, so the next Info asks for it
 * again. What has loaded is kept for the page: an editor built later draws
 * it at once. Named for webpack, as the other tools' chunks are. A note's
 * status line and a limit's counter are chunks too, which CountsFooter
 * loads where and when they are drawn.
 */
let infoCode: Promise<InfoCode> | null = null;
let infoLoaded: InfoCode | null = null;
function loadInfo(): Promise<InfoCode> {
  infoCode ??= import(/* webpackChunkName: "editor-counts-sheet" */ './mobile/counts-sheet.js').then(
    (module) => (infoLoaded = module),
    (error: unknown) => {
      infoCode = null;
      throw error;
    },
  );

  return infoCode;
}

/** The soft limit `limit` sets, if it sets one: a positive number of characters. */
const softLimit = (limit: number | undefined): number | null =>
  limit !== undefined && Number.isFinite(limit) && limit > 0 ? limit : null;

interface CountsOptions {
  /** The status line under the text: a note's, with a mouse. */
  line: boolean;
  /** RichEditorProps.characterLimit as the host gave it: ignored unless a positive number. */
  limit: number | undefined;
  /** The host follows the characters (RichEditorProps.onCharacterCountChange), or undefined. */
  onCharacterCount?: (count: number) => void;
  /** Info was chosen: its sheet shows until it closes. */
  info: boolean;
  /** Where the Info sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /**
   * The Info sheet closed (`failed` false), or its code could not load
   * (`failed` true): it shows no more, and the next Info asks for it again.
   */
  onInfoClose: (failed: boolean) => void;
  /** The editor's notice: says so when the Info sheet's code cannot load. */
  notify: (notice: EditorNotice) => void;
  translate: EditorTranslate;
}

interface Counts {
  /** The foot of the frame: the status line and the limit's counter, or nothing. */
  footer: ReactNode;
  /** The Info sheet, while it is open. */
  sheet: ReactNode;
  /** The characters now (the handle's characterCount), counted at once. */
  characterCount: () => number;
}

/**
 * `editor`'s words, characters and reading time where something shows them:
 * the foot of the frame, with the status line or a limit's counter, and the
 * Info sheet while it is open. One store counts for both (createCounts), in
 * the editor's language as the host gives it when they are counted, and
 * only while one of them shows or the host follows the characters, which it
 * is told as the editor opens, then each time the number changes, as the
 * counts shown are: at most every COUNTS_DELAY_MS.
 *
 * The foot is drawn with the editor, the status line and the counter in
 * it as their code comes (CountsFooter); the sheet's code loads the first
 * time Info opens. A sheet whose code cannot load closes again, and the
 * notice says so, as version history's does: the next Info asks for it
 * again, and the root gives the editor focus back only if nothing else took
 * it meanwhile (onInfoClose). The host's characterCount counts at once (docCounts), whether
 * anything shows the counts or not.
 */
export function useCounts(editor: Editor | null, options: CountsOptions): Counts {
  // Read when counting: the language the host gives then.
  const current = useEditorHost();
  const host = useRef(current);
  host.current = current;
  const locale = useCallback(() => textLanguage(host.current.i18n?.locale()), []);
  const latest = useRef(options);
  latest.current = options;
  // The sheet's code came in: drawn again, with it.
  const [, arrived] = useState(0);

  useEffect(() => {
    if (!options.info || infoLoaded) {
      return undefined;
    }
    let live = true;
    loadInfo().then(
      () => live && arrived((count) => count + 1),
      () => {
        if (!live) {
          return;
        }
        latest.current.onInfoClose(true);
        latest.current.notify({
          text: latest.current.translate(
            'rich-editor.counts-info-unavailable',
            "Couldn't load Info. Check your connection and try again.",
          ),
          undo: false,
        });
      },
    );

    return () => {
      live = false;
    };
  }, [options.info]);

  const store = useMemo(() => (editor ? createCounts(editor, locale) : null), [editor, locale]);
  // Close, Escape or a tap outside the sheet.
  const closeSheet = useCallback(() => latest.current.onInfoClose(false), []);

  // The host follows the characters: a listener of the store, as what shows the counts is.
  const following = options.onCharacterCount !== undefined;
  const told = useRef<number | null>(null);
  useEffect(() => {
    if (!store || !following) {
      return undefined;
    }
    const tell = () => {
      const { characters } = store.get();
      if (told.current !== characters) {
        told.current = characters;
        latest.current.onCharacterCount?.(characters);
      }
    };
    const stop = store.subscribe(tell);
    tell();

    return stop;
  }, [store, following]);

  const characterCount = useCallback(
    () => (editor ? docCounts(editor.state.doc, locale()).characters : 0),
    [editor, locale],
  );

  const limit = softLimit(options.limit);
  const footer =
    store && (options.line || limit !== null) ? (
      <CountsFooter counts={store} line={options.line} limit={limit} translate={options.translate} />
    ) : null;
  const Sheet = infoLoaded?.CountsSheet;
  const sheet =
    options.info && store && Sheet ? (
      <Sheet counts={store} container={options.container} onClose={closeSheet} translate={options.translate} />
    ) : null;

  return { footer, sheet, characterCount };
}
