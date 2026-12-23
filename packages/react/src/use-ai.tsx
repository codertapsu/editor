import type { Editor } from '@tiptap/react';
import {
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { trackChanges } from './editor/track-changes.js';
import { SheetShell } from './mobile/sheet-shell.js';
import type { AiTarget } from './models/ai-target.model.js';
import type { EditorAi } from './models/editor-ai.model.js';
import type { EditorMarkdown } from './models/editor-markdown.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';

type MarkdownLoader = () => Promise<EditorMarkdown>;
/** The host's Markdown, and AI help's sheet: what AI help needs once it opens. */
type Loaded = [EditorMarkdown, typeof import('./mobile/ai-sheet.js')];

/**
 * The host's Markdown, by the loader it lends (EditorHost.markdown), and AI
 * help's sheet, a chunk of its own off the editor's first load (with what
 * writes the input, reads the answer and puts it in, and the sheet's own
 * Vietnamese, which is added to the editor's words as the chunk comes:
 * addEditorWords): both loaded the first time AI help opens, since most
 * visits to a note never open it. One request per loader, shared by every
 * editor it is lent to, and forgotten if it fails, so that the next press
 * asks again.
 */
const loading = new WeakMap<MarkdownLoader, Promise<Loaded>>();

function load(loader: MarkdownLoader): Promise<Loaded> {
  let both = loading.get(loader);
  if (!both) {
    both = Promise.all([
      // A loader that throws, rather than rejects, fails the same way.
      Promise.resolve().then(loader),
      // Named for webpack, as the code highlighter's chunk is. Its words are added as it comes,
      // whether or not the host's Markdown is in yet: before the sheet draws, which waits for both.
      import(/* webpackChunkName: "editor-ai" */ './mobile/ai-sheet.js').then((sheet) => {
        addEditorWords(sheet.AI_VI);

        return sheet;
      }),
    ]).catch((error: unknown) => {
      loading.delete(loader);
      throw error;
    });
    loading.set(loader, both);
  }

  return both;
}

interface AiOptions {
  /** The host's AI help where this surface offers it (PROFILE_TOOLS); else null, and nothing shows. */
  ai: EditorAi | null;
  /** The host's Markdown (EditorHost.markdown): the input and the answer are Markdown, so without it nothing shows. */
  markdown: MarkdownLoader | null;
  /** Whether the editor takes edits now: only then is AI help offered. */
  editable: boolean;
  /** A coarse pointer: the sheet takes the keyboard's place, and after an answer goes in the keyboard stays down. */
  touch: boolean;
  /** Where the sheet goes: the dialog the editor sits in, else <body>. */
  container: HTMLElement;
  allowedSchema: () => number;
  /** The notice under the editor: what went in says so there, and offers Undo; a sheet that cannot load says so. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/** What the editor's root needs of AI help. */
interface AiHelp {
  /**
   * Opens AI help on the selection, or on the whole text (`whole`, as "/"
   * does, or with nothing selected); null where it is not offered, and its
   * entries do not show: also once the host's AI help said it is off, for
   * as long as the host lends that same object.
   */
  open: ((whole: boolean) => void) | null;
  /** Whether its sheet is open, or its code on the way: the dock makes way meanwhile, as for every sheet. */
  sheetOpen: boolean;
  /** The sheet: its frame while its code is on the way (AiLoading), then the sheet itself. */
  view: ReactNode;
}

interface AiLoadingProps {
  container: HTMLElement;
  /** Close, Escape or a tap outside: what is on the way then opens nothing. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * AI help's sheet while its code and the host's Markdown are on the way:
 * its frame at once, with Close and a line that says it is loading, so that
 * a slow load neither seems to do nothing nor leaves no way out. Focus goes
 * into it, as it does into each of the sheet's views (AiSheet), which takes
 * its place once they are in.
 */
function AiLoading({ container, onClose, translate: t }: AiLoadingProps) {
  const body = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    body.current?.focus({ preventScroll: true });
  }, []);

  return (
    <SheetShell title={t('rich-editor.ai', 'Write with AI')} container={container} onClose={onClose} translate={t}>
      <div ref={body} className="zre-ai__body" tabIndex={-1} aria-busy="true">
        <p className="zre-ai__meta">{t('rich-editor.ai-loading', 'Opening Write with AI…')}</p>
      </div>
    </SheetShell>
  );
}

/**
 * AI help (EditorHost.ai), with the host's Markdown: its entries (a ✨ in
 * the toolbar's text row, in the toolbar over a note's selection, and "/"
 * → AI help) open it on the selection, or on the whole text. Offered only
 * while the editor takes edits, on the surfaces that offer it
 * (PROFILE_TOOLS); the entries keep out of code.
 *
 * What it works on is taken as its button is pressed, and followed through
 * every change from then on (trackChanges), until the sheet closes. The
 * sheet opens at once, the dock out of the way (by touch the keyboard goes
 * down, and the sheet takes its place): its frame, with Close and a line
 * that says it is loading (AiLoading), until its code and the host's
 * Markdown are in. Closed meanwhile, nothing opens when they come. If they
 * cannot load, the notice says so, and the next press asks again.
 * Everything else is the sheet's (AiSheet), in its chunk: nothing is sent
 * before an action is chosen there.
 *
 * Once the host says AI help is off (AiRunError's `off`), its entries go as
 * the sheet closes, and focus goes to the text, as from any sheet's Close;
 * they come back when the host lends another object (EditorHost.ai), which
 * is why a host should lend the same one for as long as nothing changed.
 */
export function useAi(editor: Editor | null, options: AiOptions): AiHelp {
  const latest = useRef(options);
  latest.current = options;
  const [target, setTarget] = useState<AiTarget | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The host's AI help that said it is off, as its sheet closed: its entries do not show while the
  // host lends that same object, and come back with another.
  const [offAi, setOffAi] = useState<EditorAi | null>(null);
  // What the open sheet works on, followed until it closes: a load that ends once it is another, or
  // none, is about a sheet that is gone.
  const following = useRef<AiTarget | null>(null);

  // Gone: nothing is followed any more, and a sheet still loading opens nowhere.
  useEffect(
    () => () => {
      following.current?.changes.stop();
      following.current = null;
    },
    [],
  );

  const { ai, markdown } = options;
  const gone = !editor || !ai || !markdown;
  // The host took AI help back, or its Markdown, or the editor went: the sheet goes with them (its
  // run aborted as it goes), what it worked on is no longer followed, and nothing of it comes back
  // by itself when they do.
  useEffect(() => {
    if (gone) {
      following.current?.changes.stop();
      following.current = null;
      setTarget(null);
    }
  }, [gone]);

  if (!editor || !ai || !markdown) {
    return { open: null, sheetOpen: false, view: null };
  }

  const close = (off: EditorAi | null = null) => {
    following.current?.changes.stop();
    following.current = null;
    setTarget(null);
    if (off) {
      setOffAi(off);
    }
  };

  const open = (whole: boolean) => {
    if (following.current || editor.isDestroyed || !editor.isEditable) {
      return;
    }
    const { doc, selection } = editor.state;
    const all = whole || selection.empty || (selection.from === 0 && selection.to === doc.content.size);
    const next: AiTarget = {
      doc,
      from: all ? 0 : selection.from,
      to: all ? doc.content.size : selection.to,
      whole: all,
      selection,
      changes: trackChanges(editor),
    };
    following.current = next;
    if (latest.current.touch) {
      editor.commands.blur();
    }
    setTarget(next);
    load(markdown).then(setLoaded, () => {
      if (following.current !== next || editor.isDestroyed) {
        return;
      }
      close();
      const t = latest.current.translate.current;
      latest.current.notify({
        text: t('rich-editor.ai-load-failed', "Couldn't open Write with AI. Check your connection and try again."),
        undo: false,
      });
      if (!latest.current.touch) {
        editor.commands.focus();
      }
    });
  };

  const Sheet = loaded?.[1].AiSheet;
  const view = () => {
    if (!target) {
      return null;
    }
    if (!loaded || !Sheet) {
      return (
        <AiLoading
          container={options.container}
          onClose={() => {
            close();
            if (!editor.isDestroyed) {
              editor.commands.focus();
            }
          }}
          translate={options.translate.current}
        />
      );
    }

    return (
      <Sheet
        editor={editor}
        target={target}
        ai={ai}
        markdown={loaded[0]}
        allowed={() => latest.current.allowedSchema()}
        touch={options.touch}
        container={options.container}
        notify={(notice) => latest.current.notify(notice)}
        onClose={close}
        translate={options.translate.current}
      />
    );
  };

  return {
    open: options.editable && ai !== offAi ? open : null,
    sheetOpen: target !== null,
    view: view(),
  };
}
