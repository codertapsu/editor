import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { giveUpPlace } from './editor/insert-place.js';
import type { EditorMarkdown } from './models/editor-markdown.model.js';
import type { EditorTemplates } from './models/editor-templates.model.js';
import type { InsertPlace } from './models/insert-place.model.js';
import type { MoreItem } from './models/more-item.model.js';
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
  /** The document's name (EditorHost.title): what a template of it may be called. */
  title: (() => string | null | undefined) | undefined;
  /** Where More options are (a note): "Save as template" is there, where the host keeps templates. */
  savable: boolean;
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
  /** More options' "Save as template"; null where nothing is kept. */
  item: MoreItem | null;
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
 * "Save as template", in a note's More options where the host keeps
 * templates (EditorTemplates.save), asks for a name in a sheet of its own,
 * and hands the host the document as it is then, made to start from
 * (asTemplate). The notice under the editor says what came of it.
 *
 * What is here is what the entries need; the sheets, reading a template,
 * putting it in and making one are the chunk's (mobile/template-sheet.tsx).
 */
export function useTemplates(editor: Editor | null, options: TemplatesOptions): Templates {
  const latest = useRef(options);
  latest.current = options;
  const [opening, setOpening] = useState<Opening | null>(null);
  const [code, setCode] = useState<SheetCode | null>(null);
  // "Save as template": its sheet open, or its code on the way.
  const [saving, setSaving] = useState(false);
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
  const unavailable = () =>
    latest.current.notify(
      latest.current.translate(
        'rich-editor.template-unavailable',
        "Couldn't open the templates. Check your connection and try again.",
      ),
    );

  // A method of the host's object: called on it, as `list` is.
  const keep = offered && options.savable && typeof provider?.save === 'function' ? provider : null;
  // The note stopped taking edits: the sheet goes for good, not to come back by itself with them.
  useEffect(() => {
    if (!keep) {
      setSaving(false);
    }
  }, [keep]);

  return {
    offered,
    open: opening !== null || saving,
    show: (place) => {
      close();
      if (!editor || editor.isDestroyed || !provider || !offered) {
        place.stop();

        return;
      }
      held.current = place;
      setOpening({ place, provider });
      loadTemplateSheet().then(setCode, () => {
        if (held.current !== place) {
          return;
        }
        held.current = null;
        setOpening(null);
        giveUpPlace(editor, place);
        unavailable();
      });
    },
    item: keep
      ? {
          id: 'template-save',
          label: options.translate('rich-editor.template-save', 'Save as template'),
          icon: 'library_add',
          run: () => {
            setSaving(true);
            loadTemplateSheet().then(setCode, () => {
              setSaving(false);
              if (!options.fullScreen) {
                editor?.commands.focus();
              }
              unavailable();
            });
          },
        }
      : null,
    view:
      editor && saving && code && keep ? (
        <code.TemplateSaveSheet
          editor={editor}
          provider={keep}
          title={options.title?.()}
          container={options.container}
          notify={options.notify}
          onClose={() => setSaving(false)}
          translate={options.translate}
        />
      ) : editor && opening && code ? (
        <code.TemplateSheet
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
