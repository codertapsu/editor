import { docToDisplayHtml, richContentTexts } from '@codertapsu/editor-render';
import type { JSONContent } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { insertTemplate, listedTemplates, loadMarkdown, templateDoc } from '../editor/templates.js';
import type { EditorMarkdown } from '../models/editor-markdown.model.js';
import type { EditorTemplate } from '../models/editor-template.model.js';
import type { EditorTemplates } from '../models/editor-templates.model.js';
import type { InsertPlace } from '../models/insert-place.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { SheetShell } from './sheet-shell.js';

/**
 * The template sheet's own Vietnamese, which comes with this chunk: the code
 * that loads it (use-templates.tsx) adds it to the editor's words as it
 * comes, before the sheet draws. Exported, so that it goes by a value the
 * app takes from the chunk, which no build drops (addEditorWords says why).
 */
export { TEMPLATES_VI } from '../i18n/templates-vi.js';

/**
 * The list's request: under way, failed, or answered, with the host's
 * Markdown where a template listed is written in it.
 */
type Listing =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'loaded'; templates: readonly EditorTemplate[]; markdown: EditorMarkdown | null };

/** The template picked, by its place in the list, and what it puts in: null when it holds nothing to put in. */
interface Picked {
  index: number;
  template: EditorTemplate;
  doc: JSONContent | null;
}

interface TemplateSheetProps {
  editor: Editor;
  /** Where the template picked lands: where "+" was opened, or the "/query" typed for it, followed since. */
  place: InsertPlace;
  /** The host's templates (EditorHost.templates). */
  provider: EditorTemplates;
  /** The host's Markdown (EditorHost.markdown): without it, templates written in Markdown are left out. */
  markdown: (() => Promise<EditorMarkdown>) | null;
  /** The newest schema the editor may write now: a template shows, and goes in, as the editor may write it. */
  allowed: () => number;
  /** The whole screen (on a phone, where the dock sits on the keyboard); else a large dialog. */
  fullScreen: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** The notice under the editor: a template that cannot go in says why there. */
  notify: (text: string | null) => void;
  /** Closed, with a template in or none: the sheet has given the editor focus back. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * The host's templates (EditorHost.templates), each a button with its name
 * and what it is for, in the host's order. A template picked shows
 * read-only, drawn as the read view draws it, as it would go in (cleaned as
 * a paste of it would be: templateDoc), with Insert; Back returns to the
 * list. One that holds nothing the editor could
 * put in says so in place of the preview, and has no Insert.
 *
 * The list is asked for as the sheet opens, and again with Retry after it
 * failed; the request is aborted once the sheet closes, and what it answers
 * after that is dropped. A template written in Markdown needs the host's
 * Markdown, loaded with the list where one is. Nothing of the host's (a
 * template's name, its description, an error) ever goes in as HTML: those
 * are text, and an error is never shown at all.
 *
 * Insert puts the template in at `place` (insertTemplate), only while the
 * editor takes edits, and closes the sheet; the caret goes to the end of
 * what went in. A modal dialog (SheetShell): the whole screen on a phone, a
 * large dialog elsewhere. Focus goes into the view shown, and back to the
 * template's row from its preview; closed, the sheet gives the editor focus
 * back, inside the tap, as a phone's keyboard needs.
 */
export function TemplateSheet({
  editor,
  place,
  provider,
  markdown,
  allowed,
  fullScreen,
  container,
  notify,
  onClose,
  translate: t,
}: TemplateSheetProps) {
  const body = useRef<HTMLDivElement>(null);
  const [listing, setListing] = useState<Listing>({ state: 'loading' });
  // Raised by Retry, to ask for the list again.
  const [asked, setAsked] = useState(0);
  const [picked, setPicked] = useState<Picked | null>(null);
  // The row that takes focus again, once Back returns to the list.
  const returnTo = useRef<number | null>(null);

  useEffect(() => {
    const request = new AbortController();
    setListing({ state: 'loading' });
    // A host's mistake (a throw, an answer that is no list) reads as a failed request, and never breaks the sheet.
    Promise.resolve()
      .then(() => provider.list({ signal: request.signal }))
      .then(async (answer): Promise<Listing> => {
        const templates = listedTemplates(answer, markdown !== null);
        if (!templates) {
          throw new TypeError('The templates are no list');
        }
        const reader =
          markdown && templates.some((template) => typeof template.content === 'string')
            ? await loadMarkdown(markdown)
            : null;

        return { state: 'loaded', templates, markdown: reader };
      })
      .then(
        (loaded) => {
          if (!request.signal.aborted) {
            setListing(loaded);
          }
        },
        // Aborted, as the sheet closed: nothing to show.
        () => {
          if (!request.signal.aborted) {
            setListing({ state: 'failed' });
          }
        },
      );

    return () => request.abort();
  }, [provider, markdown, asked]);

  // Focus into the view shown: the row of the template just left (Back), or
  // the view itself, read from its top.
  useEffect(() => {
    const left = returnTo.current;
    returnTo.current = null;
    const row = left === null ? null : body.current?.querySelectorAll<HTMLElement>('.zre-sheet__item')[left];
    (row ?? body.current)?.focus({ preventScroll: !row });
  }, [picked]);

  const texts = useMemo(() => richContentTexts(t), [t]);
  // The template as the read view draws it, as it would go in.
  const html = useMemo(() => (picked?.doc ? docToDisplayHtml(picked.doc, undefined, texts) : ''), [picked, texts]);

  // Inside the tap, as every close: the editor's focus brings the keyboard back on iOS.
  const close = () => {
    if (!editor.isDestroyed) {
      editor.commands.focus();
    }
    onClose();
  };

  const insert = () => {
    if (!picked?.doc) {
      return;
    }
    // Not into an editor that stopped taking edits meanwhile (a note gone
    // view-only): the server would drop the change, and every edit built on
    // it after.
    if (editor.isDestroyed || !editor.isEditable) {
      notify(t('rich-editor.not-editable-now', "This can't be edited right now."));
      close();
    } else if (insertTemplate(editor, picked.doc, place.range(), allowed())) {
      // The editor has focus already, the caret at the end of what went in.
      onClose();
    } else {
      notify(t('rich-editor.template-unusable', "This template can't be used."));
      close();
    }
  };

  const list = () => {
    if (listing.state === 'loading') {
      return <p className="zre-templates__message">{t('rich-editor.template-loading', 'Loading templates…')}</p>;
    }
    if (listing.state === 'failed') {
      return (
        <div className="zre-templates__message">
          <p role="alert">{t('rich-editor.template-failed', "Couldn't load the templates.")}</p>
          <button
            type="button"
            className="zre-templates__retry"
            onClick={() => {
              // The button goes as the list is asked for again: focus stays in the sheet, on what it says.
              body.current?.focus();
              setAsked((count) => count + 1);
            }}>
            {t('rich-editor.retry', 'Retry')}
          </button>
        </div>
      );
    }
    if (listing.templates.length === 0) {
      return <p className="zre-templates__message">{t('rich-editor.template-empty', 'No templates yet.')}</p>;
    }
    const reader = listing.markdown;

    return (
      <ul className="zre-sheet__list">
        {listing.templates.map((template, index) => (
          <li key={`${index}-${template.id}`}>
            <button
              type="button"
              className="zre-sheet__item"
              data-template={template.id}
              onClick={() => setPicked({ index, template, doc: templateDoc(editor, template, allowed(), reader) })}>
              <span>{template.name}</span>
              {template.description && <small>{template.description}</small>}
            </button>
          </li>
        ))}
      </ul>
    );
  };

  const preview = ({ template, doc }: Picked) => (
    <>
      <h3 className="zre-templates__heading">{template.name}</h3>
      {template.description && <p className="zre-templates__about">{template.description}</p>}
      {doc ? (
        // The renderer's markup alone goes in as HTML: docToDisplayHtml escapes
        // every text and attribute it writes, and checks every address again,
        // which is the only reason it may.
        <div className="zdoc-view zre-templates__preview">
          <div className="zdoc" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : (
        <p className="zre-templates__unusable">{t('rich-editor.template-unusable', "This template can't be used.")}</p>
      )}
    </>
  );

  return (
    <SheetShell
      title={t('rich-editor.template-title', 'Templates')}
      container={container}
      size={fullScreen ? 'full' : 'large'}
      onBack={
        picked
          ? () => {
              returnTo.current = picked.index;
              setPicked(null);
            }
          : undefined
      }
      onClose={close}
      translate={t}>
      <div
        ref={body}
        className="zre-templates__body"
        tabIndex={-1}
        aria-busy={(!picked && listing.state === 'loading') || undefined}>
        {picked ? preview(picked) : list()}
      </div>
      {picked?.doc && (
        <div className="zre-templates__actions">
          <button type="button" className="zre-templates__insert" onClick={insert}>
            {t('rich-editor.insert', 'Insert')}
          </button>
        </div>
      )}
    </SheetShell>
  );
}
