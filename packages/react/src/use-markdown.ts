import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef } from 'react';

import { followPaste, type PastedMarkdown } from './editor/markdown-paste.js';
import type { EditorMarkdown } from './models/editor-markdown.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorTextFile } from './models/editor-text-file.model.js';
import type { MoreItem } from './models/more-item.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type MarkdownLoader = () => Promise<EditorMarkdown>;
/** The host's Markdown, and Markdown's actions: what a paste or an entry of More options needs. */
type Loaded = [EditorMarkdown, typeof import('./editor/markdown-actions.js')];

/**
 * The host's Markdown, by the loader it lends (EditorHost.markdown), and
 * Markdown's actions, a chunk of their own off the editor's first load, both
 * loaded the first time a paste or More options needs them: one request per
 * loader, shared by every editor it is lent to, and forgotten if it fails,
 * so that the next time asks again. Once in, they are kept (`loaded`), for
 * an entry of More options to run at once, inside its tap.
 */
const loading = new WeakMap<MarkdownLoader, Promise<Loaded>>();
const loaded = new WeakMap<MarkdownLoader, Loaded>();

function load(loader: MarkdownLoader): Promise<Loaded> {
  let both = loading.get(loader);
  if (!both) {
    both = Promise.all([
      // A loader that throws, rather than rejects, fails the same way.
      Promise.resolve().then(loader),
      // Named for webpack, as the code highlighter's chunk is.
      import(/* webpackChunkName: "editor-markdown" */ './editor/markdown-actions.js'),
    ]).then(
      (pair): Loaded => {
        loaded.set(loader, pair);

        return pair;
      },
      (error: unknown) => {
        loading.delete(loader);
        throw error;
      },
    );
    loading.set(loader, both);
  }

  return both;
}

/**
 * How long a paste waits for its Markdown: one that has not loaded by then
 * (a load that never ends) leaves the paste as it went in, and is no longer
 * followed.
 */
const FOLLOW_MS = 15_000;

/**
 * Once the composition under way has ended, and ProseMirror has taken its
 * text in, as the dock's margins wait for it (rich-editor-root.tsx).
 */
const composed = (dom: HTMLElement) =>
  new Promise<void>((resolve) => {
    dom.addEventListener('compositionend', () => window.setTimeout(resolve, 50), { once: true });
  });

/**
 * The clipboard written now, inside the tap that chose Copy, with the
 * note's text still to come (`text`): a ClipboardItem takes a promise of
 * it. Null where the clipboard here takes no such item.
 */
function writeLater(text: () => Promise<string>): Promise<void> | null {
  const clipboard = typeof ClipboardItem === 'function' ? (navigator as Partial<Navigator>).clipboard : undefined;
  if (typeof clipboard?.write !== 'function') {
    return null;
  }
  try {
    return clipboard.write([
      new ClipboardItem({ 'text/plain': text().then((value) => new Blob([value], { type: 'text/plain' })) }),
    ]);
  } catch (error) {
    return Promise.reject(error);
  }
}

interface MarkdownOptions {
  /** The host's Markdown (EditorHost.markdown); null without it, and nothing here shows or runs. */
  loader: MarkdownLoader | null;
  /** Whether More options offers the note as Markdown on this surface (PROFILE_TOOLS). */
  offer: boolean;
  /** By touch, Share in place of Download, and the keyboard stays down. */
  touch: boolean;
  /** The host's (EditorHost.saveFile), which saves and shares a file in the editor's stead. */
  saveFile: ((file: EditorTextFile) => Promise<void>) | null;
  allowedSchema: () => number;
  /** The notice under the editor: pasted Markdown says so there, and offers Undo; a copy says so. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/** What the editor's root needs of Markdown. */
interface MarkdownState {
  /** MarkdownPaste's `pasted`: null while the host lends no Markdown, and pasted text goes in as ever. */
  paste: ((paste: PastedMarkdown) => void) | null;
  /** More options' entries, before Version history: Copy, then Download or Share; none where not offered. */
  items: MoreItem[];
  /** More options is opening: what its entries need starts loading, so that a choice runs inside its tap. */
  preload: () => void;
}

const NONE: MarkdownState = { paste: null, items: [], preload: () => undefined };

/**
 * Markdown in the editor, with the host's Markdown (EditorHost.markdown):
 * pasted, and on a note taken out through More options.
 *
 * Pasted text that looks like Markdown (MarkdownPaste) goes in plain first,
 * as any paste does. Once the host's Markdown and this editor's actions
 * have loaded, it takes Markdown's structure in its place, in one
 * transaction (convertPaste), only while the editor takes edits and that
 * range holds exactly what the paste put there: a change to it meanwhile,
 * this person's or a collaborator's, leaves it plain, and says nothing. A
 * load that fails leaves it plain too, and the next paste asks again.
 *
 * The notice under the editor says so, and offers Undo as it does after a
 * delete (`undo`): the dock's own command, which takes back the structure
 * and leaves the text as pasted. The offer stands until this person's next
 * change, after which Undo would take back something else; a
 * collaborator's change leaves it.
 */
export function useMarkdown(editor: Editor | null, options: MarkdownOptions): MarkdownState {
  const latest = useRef(options);
  latest.current = options;
  // The pastes still followed, each given up as the editor is torn down
  // (unmounted), a moment before Tiptap destroys it: one that has not taken
  // its structure by then stays as it went in.
  const following = useRef(new Set<() => void>());
  useEffect(() => {
    const pastes = following.current;

    return () => {
      for (const giveUp of pastes) {
        giveUp();
      }
    };
  }, []);
  const { loader } = options;
  if (!editor || !loader) {
    return NONE;
  }

  // Each paste is followed until its structure goes in, or it is given up:
  // its Markdown not in after FOLLOW_MS, the editor torn down or destroyed
  // meanwhile, or no longer taking edits. Never mid-composition: replacing
  // the line an IME is writing in would cut its word, or double it, so the
  // structure waits for it to end.
  const paste = (pasted: PastedMarkdown) => {
    const followed = followPaste(editor);
    let givenUp = false;
    const giveUp = () => {
      givenUp = true;
      followed.stop();
    };
    const timer = window.setTimeout(giveUp, FOLLOW_MS);
    following.current.add(giveUp);
    void load(loader)
      .then(async ([markdown, { convertPaste }]) => {
        while (!givenUp && !editor.isDestroyed && editor.view.composing) {
          await composed(editor.view.dom);
        }
        const landed = followed.landed();
        if (
          !givenUp &&
          landed &&
          !editor.isDestroyed &&
          editor.isEditable &&
          convertPaste(editor, pasted, landed, markdown, latest.current.allowedSchema())
        ) {
          latest.current.notify({
            text: latest.current.translate.current('rich-editor.markdown-pasted', 'Pasted as Markdown.'),
            undo: true,
          });
        }
      })
      // What could not load, or could not read the text, leaves the paste as it went in.
      .catch(() => undefined)
      .finally(() => {
        window.clearTimeout(timer);
        followed.stop();
        following.current.delete(giveUp);
      });
  };

  const say = (text: string) => latest.current.notify({ text, undo: false });

  // An entry of More options: the note copied, downloaded or shared as
  // Markdown (exportNote). With a mouse, the editor takes focus back, as
  // when More options closes; by touch the keyboard stays down. It runs at
  // once when what it needs came in as More options opened (preload), as
  // the clipboard and the share sheet want inside a tap in some browsers.
  // Chosen before that, Copy still writes the clipboard inside the tap, the
  // text to come once Markdown is in, where the clipboard takes that
  // (writeLater); else, and for Download and Share, which would be refused
  // once the tap is over, the notice asks to try again in a moment. A load
  // that fails says so.
  const takeOut = (how: 'copy' | 'download' | 'share') => {
    if (editor.isDestroyed) {
      return;
    }
    if (!latest.current.touch) {
      editor.commands.focus();
    }
    const { saveFile, translate } = latest.current;
    const t = translate.current;
    const ready = loaded.get(loader);
    if (ready) {
      const [markdown, { exportNote }] = ready;
      exportNote({ editor, markdown, how, saveFile, translate: t, say });

      return;
    }
    const loading = load(loader);
    const unavailable = () =>
      say(t('rich-editor.markdown-unavailable', "Couldn't load Markdown. Check your connection and try again."));
    const writing =
      how === 'copy'
        ? writeLater(() => loading.then(([markdown, { noteMarkdown }]) => noteMarkdown(editor, markdown)))
        : null;
    if (writing) {
      writing.catch(() => undefined);
      loading.then(([, { sayCopied }]) => sayCopied(writing, t, say), unavailable);

      return;
    }
    say(t('rich-editor.markdown-preparing', 'Preparing Markdown… Try again in a moment.'));
    loading.catch(unavailable);
  };

  const t = options.translate.current;
  const items: MoreItem[] = options.offer
    ? [
        {
          id: 'markdown-copy',
          label: t('rich-editor.markdown-copy', 'Copy as Markdown'),
          icon: 'content_copy',
          run: () => takeOut('copy'),
        },
        options.touch
          ? {
              id: 'markdown-share',
              label: t('rich-editor.markdown-share', 'Share as Markdown'),
              icon: 'share',
              run: () => takeOut('share'),
            }
          : {
              id: 'markdown-download',
              label: t('rich-editor.markdown-download', 'Download as Markdown'),
              icon: 'download',
              run: () => takeOut('download'),
            },
      ]
    : [];

  // More options is opening: what its entries need starts loading. Each
  // surface whose More options open at all offers these entries among them
  // (PROFILE_TOOLS). A load that fails says so only once an entry is chosen,
  // and is asked for again then.
  const preload = () => {
    load(loader).catch(() => undefined);
  };

  return { paste, items, preload };
}
