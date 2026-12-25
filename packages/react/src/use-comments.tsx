import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { commentAt } from './editor/comment-layer.js';
import type { CommentsSession } from './editor/comments-session.js';
import type { CommentsProvider } from './models/comments-provider.model.js';
import type { MoreItem } from './models/more-item.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';

type CommentsCode = typeof import('./comments-chunk.js');

/**
 * The comments' code, with its own Vietnamese (addEditorWords): a chunk of
 * its own, loaded with the first note whose host lends comments. One request,
 * shared; one that fails is asked for again as they are asked for.
 */
let commentsCode: Promise<CommentsCode> | null = null;
function loadComments(): Promise<CommentsCode> {
  commentsCode ??= import(/* webpackChunkName: "editor-comments" */ './comments-chunk.js').then(
    (code) => {
      addEditorWords(code.COMMENTS_VI);

      return code;
    },
    (error: unknown) => {
      commentsCode = null;
      throw error;
    },
  );

  return commentsCode;
}

/** How long a passage gone to from the sheet stays marked more strongly, once the sheet is out of its way. */
const POINTED_MS = 3_000;

/** What opens the comments: tells them what to show, and whether they open at all. */
type Opening = (session: CommentsSession) => boolean;

interface CommentsOptions {
  /** The host's comments, on a surface that offers them (EditorHost.comments); null for none. */
  provider: CommentsProvider | null;
  /** The editor is wide enough, with a mouse: they stand beside the text, else in a sheet over it. */
  wide: boolean;
  /** The sheet takes the whole screen, on a phone. */
  fullScreen: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** They open beside the text: what else is there makes way. */
  onPanel: () => void;
  /** The notice under the editor. */
  notify: (text: string | null) => void;
  translate: EditorTranslate;
}

/** What the editor's root needs of the comments. */
interface CommentsOffer {
  /** The toolbar's button: comments on the selection, opens the thread the caret is in, or all of them. Null for none. */
  open: (() => void) | null;
  /** Opens them, at a thread the host names (a notice's link). False where there are none. */
  openThread: (id?: string) => boolean;
  /** A passage was clicked in the text (CommentLayer). */
  pressed: (id: string) => void;
  /** More's entry, with how many threads are open. */
  item: MoreItem | null;
  /** They stand beside the text (the root's zre--comments). */
  isPanel: boolean;
  /** The sheet is open: the dock makes way, as for every sheet. */
  isSheet: boolean;
  panel: ReactNode;
  sheet: ReactNode;
  /** Something else takes their place beside the text. */
  closePanel: () => void;
}

const NONE = () => () => undefined;

/**
 * Comments on a note's passages (EditorHost.comments): marked in the text as
 * the note opens, and listed beside it or in a sheet. The first load has the
 * buttons and the layer the passages are drawn in; the threads, their places
 * and the list come with their chunk. A press before that is in opens them
 * once it is.
 */
export function useComments(editor: Editor | null, options: CommentsOptions): CommentsOffer {
  const latest = useRef(options);
  latest.current = options;
  const { provider, wide, translate: t } = options;
  const [held, setHeld] = useState<{ code: CommentsCode; session: CommentsSession } | null>(null);
  const [isOpen, setOpen] = useState(false);
  // Raised to ask for the code again, by a press after it could not be had.
  const [tries, setTries] = useState(0);
  const wanted = useRef<Opening | null>(null);
  // What takes the focus back as the sheet closes: the editor, or what the host opened them from.
  const opener = useRef<Element | null>(null);
  const fading = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const begin = (session: CommentsSession, opening: Opening) => {
    clearTimeout(fading.current);
    if (opening(session)) {
      setOpen(true);
      if (latest.current.wide) {
        latest.current.onPanel();
      }
    }
  };
  const beginNow = useRef(begin);
  beginNow.current = begin;

  useEffect(() => {
    if (!editor || !provider) {
      return undefined;
    }
    let session: CommentsSession | null = null;
    let gone = false;
    loadComments().then(
      (code) => {
        if (gone || editor.isDestroyed) {
          return;
        }
        session = new code.CommentsSession(provider, new code.CommentPlaces(editor));
        setHeld({ code, session });
        const opening = wanted.current;
        wanted.current = null;
        if (opening) {
          beginNow.current(session, opening);
        }
      },
      () => {
        if (!gone && wanted.current) {
          wanted.current = null;
          latest.current.notify(
            latest.current.translate(
              'rich-editor.comments-unavailable',
              "Couldn't open the comments. Check your connection and try again.",
            ),
          );
        }
      },
    );

    return () => {
      gone = true;
      clearTimeout(fading.current);
      session?.destroy();
      setHeld(null);
      setOpen(false);
    };
  }, [editor, provider, tries]);

  const count = useSyncExternalStore(
    held?.session.store.state.subscribe ?? NONE,
    () => held?.session.store.state.get().threads?.filter(({ resolvedAt }) => resolvedAt == null).length ?? 0,
    () => 0,
  );

  const show = (opening: Opening, from: Element | null = editor?.view.dom ?? null): boolean => {
    if (!editor || !provider) {
      return false;
    }
    opener.current = from;
    if (held) {
      begin(held.session, opening);
    } else {
      wanted.current = opening;
      setTries((times) => times + 1);
    }

    return true;
  };
  const back = () => editor?.commands.focus(null, { scrollIntoView: false });
  const close = () => {
    setOpen(false);
    held?.session.read(null);
  };
  const pressed = (id: string) => {
    // Over the text, a sheet would open at every click in it: the toolbar's button is lit instead, while it is written in.
    if (wide || (editor && !editor.isEditable)) {
      show((session) => {
        session.read(id);

        return true;
      });
    }
  };

  const isPanel = isOpen && wide && held !== null;
  const isSheet = isOpen && !wide && held !== null;

  return {
    open:
      editor && provider
        ? () => {
            const { from, to, empty } = editor.state.selection;
            const here = empty ? commentAt(editor.state, from, to) : null;
            show((session) => {
              if (empty) {
                session.read(here);

                return true;
              }
              const passage = session.marks.selected();
              if (passage) {
                session.begin(passage);
              } else {
                latest.current.notify(
                  latest.current.translate('rich-editor.comment-no-words', 'Select some words to comment on them.'),
                );
              }

              return passage !== null;
            });
          }
        : null,
    openThread: (id) =>
      show((session) => {
        session.read(id ?? null);

        return true;
      }, document.activeElement),
    pressed,
    item:
      editor && provider
        ? {
            id: 'comments',
            label:
              count > 0
                ? t('rich-editor.comments-count', 'Comments ({{ count }})', { count })
                : t('rich-editor.comments', 'Comments'),
            icon: 'comment',
            run: () => show(() => true),
          }
        : null,
    isPanel,
    isSheet,
    panel: isPanel ? (
      <held.code.CommentsPanel
        session={held.session}
        onClose={(inside) => {
          close();
          if (inside) {
            back();
          }
        }}
        translate={t}
      />
    ) : null,
    sheet: isSheet ? (
      <held.code.CommentsSheet
        session={held.session}
        fullScreen={options.fullScreen}
        container={options.container}
        onShow={(id) => {
          setOpen(false);
          held.session.marks.reveal(id);
          fading.current = setTimeout(() => held.session.read(null), POINTED_MS);
        }}
        onClose={() => {
          close();
          // Inside the tap, so that a phone's keyboard comes back.
          if (opener.current === editor?.view.dom) {
            editor?.commands.focus();
          } else if (opener.current instanceof HTMLElement) {
            opener.current.focus();
          }
        }}
        translate={t}
      />
    ) : null,
    closePanel: () => {
      if (isPanel) {
        close();
      }
    },
  };
}
