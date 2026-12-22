import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { giveUpPlace } from './editor/insert-place.js';
import type { EditorMarkdown } from './models/editor-markdown.model.js';
import type { EditorTemplates } from './models/editor-templates.model.js';
import type { InsertPlace } from './models/insert-place.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';

type SheetCode = typeof import('./mobile/template-sheet.js');

/**
 * The sheet's code, with what reads a template and what puts it in, loaded
 * the first time the sheet opens, since most visits to a note never open
 * it: a chunk of its own, off the editor's first load, with the sheet's own
 * Vietnamese, which is added to the editor's words as it comes
 * (addEditorWords). One request, which every editor on the page shares; one
 * that fails is forgotten, so the next press asks again.
 */
let sheetCode: Promise<SheetCode> | null = null;

export function loadTemplateSheet(): Promise<SheetCode> {
  // Named for webpack, as the code highlighter's chunk is.
  sheetCode ??= import(/* webpackChunkName: "editor-templates" */ './mobile/template-sheet.js').then(
    (code) => {
      addEditorWords(code.TEMPLATES_VI);

      return code;
    },
    (error: unknown) => {
      sheetCode = null;
      throw error;
    },
  );

  return sheetCode;
}

interface TemplatesOptions {
  /** The host's templates, where this surface offers them (PROFILE_TOOLS); else null, and nothing shows. */
  provider: EditorTemplates | null;
  /** The host's Markdown (EditorHost.markdown): without it, templates written in Markdown are left out. */
  markdown: (() => Promise<EditorMarkdown>) | null;
  /** Whether the editor takes edits: templates are offered only then. */
  editable: boolean;
  /** The whole screen (on a phone, where the dock sits on the keyboard); else a large dialog. */
  fullScreen: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  allowedSchema: () => number;
  /** The notice under the editor: a sheet that cannot load says so there, as does a template that cannot go in. */
  notify: (text: string | null) => void;
  translate: EditorTranslate;
}

/** What the editor's root needs of templates: whether "+" and "/" offer them, the sheet, and what opens it. */
interface Templates {
  offered: boolean;
  /** Whether the sheet is open, or its code on the way: the dock makes way meanwhile, as for every sheet. */
  open: boolean;
  /** "+"'s Templates, or "/"'s Template: the sheet opens, and the template picked lands at `place`. */
  show: (place: InsertPlace) => void;
  /** The sheet, once its code is in, where the root draws it. */
  view: ReactNode;
}

/** The sheet open: where the template picked lands, and the host's templates it lists. */
interface Opening {
  place: InsertPlace;
  provider: EditorTemplates;
}

/**
 * The host's templates (EditorHost.templates), on the surfaces that offer
 * them (PROFILE_TOOLS): "+"'s Templates and "/"'s Template, while the editor
 * takes edits. Either opens the sheet at once, the dock out of the way, and
 * the sheet shows once its code is in (loadTemplateSheet); the template picked goes
 * in at the place "+" or "/" was opened at, followed through every change
 * made since (InsertPlace). If the code cannot load, the notice says so, the
 * "/query" typed for it goes, as every "/" command's does, and the next
 * press asks again.
 *
 * What is here is what the entries need; the sheet, reading a template and
 * putting it in are the chunk's (mobile/template-sheet.tsx).
 */
export function useTemplates(editor: Editor | null, options: TemplatesOptions): Templates {
  const latest = useRef(options);
  latest.current = options;
  const [opening, setOpening] = useState<Opening | null>(null);
  const [Sheet, setSheet] = useState<SheetCode['TemplateSheet'] | null>(null);
  // The place followed now: a newer press, the sheet closing or the editor going lets go of it.
  const held = useRef<InsertPlace | null>(null);

  // Gone, the editor lets go of the place for good: a load that fails after
  // must find nothing to give up, nor a notice to write.
  useEffect(
    () => () => {
      held.current?.stop();
      held.current = null;
    },
    [],
  );

  const { provider } = options;
  const offered = Boolean(editor && provider) && options.editable;

  const close = () => {
    held.current?.stop();
    held.current = null;
    setOpening(null);
  };

  return {
    offered,
    open: opening !== null,
    show: (place) => {
      close();
      if (!editor || editor.isDestroyed || !provider || !offered) {
        place.stop();

        return;
      }
      held.current = place;
      setOpening({ place, provider });
      loadTemplateSheet().then(
        (code) => setSheet(() => code.TemplateSheet),
        () => {
          if (held.current !== place) {
            return;
          }
          held.current = null;
          setOpening(null);
          giveUpPlace(editor, place);
          latest.current.notify(
            latest.current.translate(
              'rich-editor.template-unavailable',
              "Couldn't open the templates. Check your connection and try again.",
            ),
          );
        },
      );
    },
    view:
      editor && opening && Sheet ? (
        <Sheet
          editor={editor}
          place={opening.place}
          provider={opening.provider}
          markdown={options.markdown}
          allowed={options.allowedSchema}
          fullScreen={options.fullScreen}
          container={options.container}
          notify={options.notify}
          onClose={close}
          translate={options.translate}
        />
      ) : null,
  };
}
