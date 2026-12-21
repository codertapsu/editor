import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef } from 'react';

import { followPaste, type PastedMarkdown } from './editor/markdown-paste.js';
import type { EditorMarkdown } from './models/editor-markdown.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type MarkdownLoader = () => Promise<EditorMarkdown>;
/** The host's Markdown, and Markdown's actions: what a paste needs. */
type Loaded = [EditorMarkdown, typeof import('./editor/markdown-actions.js')];

/**
 * The host's Markdown, by the loader it lends (EditorHost.markdown), and
 * Markdown's actions, a chunk of their own off the editor's first load, both
 * loaded the first time a paste needs them: one request per loader, shared
 * by every editor it is lent to, and forgotten if it fails, so that the
 * next time asks again.
 */
const loading = new WeakMap<MarkdownLoader, Promise<Loaded>>();

function load(loader: MarkdownLoader): Promise<Loaded> {
  let both = loading.get(loader);
  if (!both) {
    both = Promise.all([
      // A loader that throws, rather than rejects, fails the same way.
      Promise.resolve().then(loader),
      // Named for webpack, as the code highlighter's chunk is.
      import(/* webpackChunkName: "editor-markdown" */ './editor/markdown-actions.js'),
    ]).catch((error: unknown) => {
      loading.delete(loader);
      throw error;
    });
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

interface MarkdownOptions {
  /** The host's Markdown (EditorHost.markdown); null without it, and nothing here shows or runs. */
  loader: MarkdownLoader | null;
  allowedSchema: () => number;
  /** The notice under the editor: pasted Markdown says so there, and offers Undo. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/** What the editor's root needs of Markdown. */
interface MarkdownState {
  /** MarkdownPaste's `pasted`: null while the host lends no Markdown, and pasted text goes in as ever. */
  paste: ((paste: PastedMarkdown) => void) | null;
}

/**
 * Markdown in the editor, with the host's Markdown (EditorHost.markdown).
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
    return { paste: null };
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

  return { paste };
}
