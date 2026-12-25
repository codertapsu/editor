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
import { TemplateNameForm } from './template-name-form.js';

/**
 * The template sheet's own Vietnamese, which comes with this chunk: the code
 * that loads it (use-templates.tsx) adds it to the editor's words as it
 * comes, before the sheet draws. Exported, so that it goes by a value the
 * app takes from the chunk, which no build drops (addEditorWords says why).
 */
export { TEMPLATES_VI } from '../i18n/templates-vi.js';
// "Save as template", in this chunk too: a person who keeps one uses one.
export { TemplateSaveSheet } from './template-save-sheet.js';

/**
 * The list's request: under way, failed, or answered, with the host's
 * Markdown where a template listed is written in it.
 */
type Listing =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'loaded'; templates: readonly EditorTemplate[]; markdown: EditorMarkdown | null };

/** What is being done to a template of the person's own: named anew, asked whether to delete it, or either sent off. */
type Changing = 'renaming' | 'deleting' | null;

/**
 * The template picked, and what it puts in: null when it holds nothing to
 * put in, and while the host is asked for what the list left out of it, or
 * could not give it.
 */
interface Picked {
  template: EditorTemplate;
  state: 'loading' | 'failed' | 'ready';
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
 * and what it is for: the person's own first, then the others, each in the
 * host's order. A template picked shows
 * read-only, drawn as the read view draws it, as it would go in (cleaned as
 * a paste of it would be: templateDoc), with Insert; Back returns to the
 * list. One that holds nothing the editor could
 * put in says so in place of the preview, and has no Insert. The content of
 * one the list left it out of is asked for as it is picked
 * (EditorTemplates.load), once, with Retry where that fails.
 *
 * One of the person's own can be named anew, and deleted, which is asked
 * first, from its preview, where the host lends that. The list shows it so
 * once the host has done it; where it has not, a line says so, and it stays.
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
  const shown = useRef(picked);
  shown.current = picked;
  // The row that takes focus again, once Back returns to the list.
  const returnTo = useRef<string | null>(null);
  const [changing, setChanging] = useState<Changing>(null);
  // A change sent off, and what came of it: said, as the list says nothing of it.
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const nameField = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  // The request for the content of the one picked, let go of as another view shows.
  const asking = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      asking.current?.abort();
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    setListing({ state: 'loading' });
    // A host's mistake (a throw, an answer that is no list) reads as a failed request, and never breaks the sheet.
    Promise.resolve()
      .then(() => provider.list({ signal: request.signal }))
      .then(async (answer): Promise<Listing> => {
        const templates = listedTemplates(answer, markdown !== null, typeof provider.load === 'function');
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
    const row =
      left === null
        ? null
        : Array.from(body.current?.querySelectorAll<HTMLElement>('.zre-sheet__item') ?? []).find(
            (each) => each.dataset['template'] === left,
          );
    (row ?? body.current)?.focus({ preventScroll: !row });
  }, [picked?.template.id]);
  // Its name, to change: focus goes in it, and back to the view once it is done with.
  useEffect(() => {
    if (changing === 'renaming') {
      nameField.current?.focus({ preventScroll: true });
      nameField.current?.select();
    }
  }, [changing]);

  /** Shows a template, or the list again. */
  const show = (next: Picked | null) => {
    asking.current?.abort();
    setChanging(null);
    setSaid('');
    setPicked(next);
  };
  /** A template picked: shown, once the host has given what the list left out of it. */
  const pick = (template: EditorTemplate, reader: EditorMarkdown | null) => {
    if (template.content !== undefined) {
      show({ template, state: 'ready', doc: templateDoc(editor, template, allowed(), reader) });

      return;
    }
    show({ template, state: 'loading', doc: null });
    const request = new AbortController();
    asking.current = request;
    const answered = (next: Pick<Picked, 'state' | 'doc'>) =>
      setPicked((before) => (before?.template.id === template.id ? { ...before, ...next } : before));
    Promise.resolve()
      .then(() => provider.load?.(template.id, { signal: request.signal }))
      .then(async (content) => {
        if (content === undefined || content === null) {
          throw new TypeError('The template has no content');
        }
        const whole = { ...template, content };
        const read = typeof content === 'string' && markdown ? await loadMarkdown(markdown) : null;
        if (!request.signal.aborted) {
          answered({ state: 'ready', doc: templateDoc(editor, whole, allowed(), read) });
        }
      })
      .catch(() => {
        if (!request.signal.aborted) {
          answered({ state: 'failed', doc: null });
        }
      });
  };
  /**
   * Sends off a change to one of the person's own, and shows it once the host
   * has made it: in the list, and in the preview where that is still open.
   * They may have gone Back meanwhile, and on to another, which it leaves be.
   */
  const change = (what: () => Promise<unknown>, made: () => void, failed: string) => {
    setBusy(true);
    setSaid('');
    // Focus stays in the sheet: the button pressed may go.
    body.current?.focus();
    Promise.resolve()
      .then(what)
      .then(
        () => mounted.current && made(),
        () => mounted.current && setSaid(failed),
      )
      .finally(() => {
        if (mounted.current) {
          setBusy(false);
        }
      });
  };
  const listAs = (next: (templates: readonly EditorTemplate[]) => EditorTemplate[]) =>
    setListing((now) => (now.state === 'loaded' ? { ...now, templates: next(now.templates) } : now));
  const stillShown = ({ id }: EditorTemplate) => shown.current?.template.id === id;
  const rename = (template: EditorTemplate, name: string) =>
    change(
      () => provider.rename?.(template.id, name) ?? Promise.reject(new Error('Not offered')),
      () => {
        listAs((all) => all.map((each) => (each.id === template.id ? { ...each, name } : each)));
        if (stillShown(template)) {
          setPicked((now) => now && { ...now, template: { ...now.template, name } });
          setChanging(null);
        }
      },
      t('rich-editor.template-not-renamed', "Couldn't rename the template. Try again."),
    );
  const remove = (template: EditorTemplate) =>
    change(
      () => provider.remove?.(template.id) ?? Promise.reject(new Error('Not offered')),
      () => {
        listAs((all) => all.filter((each) => each.id !== template.id));
        if (stillShown(template)) {
          show(null);
        }
        setSaid(t('rich-editor.template-deleted', 'Template deleted.'));
      },
      t('rich-editor.template-not-deleted', "Couldn't delete the template. Try again."),
    );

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
      return (
        <p className="zre-templates__message">
          {t('rich-editor.template-empty', 'No templates yet.')}
          {provider.save && (
            <>
              <br />
              {t('rich-editor.template-empty-hint', 'More options has "Save as template".')}
            </>
          )}
        </p>
      );
    }
    const reader = listing.markdown;
    const rows = (templates: readonly EditorTemplate[]) => (
      <ul className="zre-sheet__list">
        {templates.map((template, index) => (
          <li key={`${index}-${template.id}`}>
            <button
              type="button"
              className="zre-sheet__item"
              data-template={template.id}
              onClick={() => pick(template, reader)}>
              <span>{template.name}</span>
              {template.description && <small>{template.description}</small>}
            </button>
          </li>
        ))}
      </ul>
    );
    const own = listing.templates.filter((template) => template.own);
    const others = listing.templates.filter((template) => !template.own);

    return own.length === 0 || others.length === 0 ? (
      rows(listing.templates)
    ) : (
      <>
        <h3 className="zre-templates__heading">{t('rich-editor.template-own', 'Yours')}</h3>
        {rows(own)}
        <h3 className="zre-templates__heading">{t('rich-editor.template-others', 'Ready-made')}</h3>
        {rows(others)}
      </>
    );
  };

  const preview = ({ template, state, doc }: Picked) => (
    <>
      {changing === 'renaming' ? (
        <TemplateNameForm
          name={template.name}
          field={nameField}
          busy={busy}
          onSave={(name) => rename(template, name)}
          onCancel={() => {
            setChanging(null);
            body.current?.focus();
          }}
          translate={t}
        />
      ) : (
        <h3 className="zre-templates__heading">{template.name}</h3>
      )}
      {template.description && <p className="zre-templates__about">{template.description}</p>}
      {doc ? (
        // The renderer's markup alone goes in as HTML: docToDisplayHtml escapes
        // every text and attribute it writes, and checks every address again,
        // which is the only reason it may.
        <div className="zdoc-view zre-templates__preview">
          <div className="zdoc" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : state === 'loading' ? (
        <p className="zre-templates__message">{t('rich-editor.template-opening', 'Loading the template…')}</p>
      ) : state === 'failed' ? (
        <div className="zre-templates__message">
          <p role="alert">{t('rich-editor.template-not-opened', "Couldn't load this template.")}</p>
          <button
            type="button"
            className="zre-templates__retry"
            onClick={() => {
              body.current?.focus();
              pick(template, null);
            }}>
            {t('rich-editor.retry', 'Retry')}
          </button>
        </div>
      ) : (
        <p className="zre-templates__unusable">{t('rich-editor.template-unusable', "This template can't be used.")}</p>
      )}
    </>
  );

  /** What can be done to the template shown, under it: to one of the person's own, more than putting it in. */
  const actions = ({ template, doc }: Picked) => {
    if (changing === 'deleting') {
      const ask = t('rich-editor.template-delete-ask', 'Delete this template?');

      return (
        <div className="zre-templates__actions" role="group" aria-label={ask}>
          <span className="zre-templates__ask">{ask}</span>
          <button
            type="button"
            className="zre-templates__retry"
            onClick={() => {
              setChanging(null);
              body.current?.focus();
            }}>
            {t('rich-editor.template-cancel', 'Cancel')}
          </button>
          <button
            type="button"
            className="zre-templates__delete"
            aria-disabled={busy || undefined}
            onClick={() => !busy && remove(template)}>
            {t('rich-editor.delete-short', 'Delete')}
          </button>
        </div>
      );
    }
    const renames = template.own && provider.rename && changing === null;
    const removes = template.own && provider.remove && changing === null;

    return doc || renames || removes ? (
      <div className="zre-templates__actions">
        {renames && (
          <button type="button" className="zre-templates__retry" onClick={() => setChanging('renaming')}>
            {t('rich-editor.template-rename', 'Rename')}
          </button>
        )}
        {removes && (
          <button type="button" className="zre-templates__retry" onClick={() => setChanging('deleting')}>
            {t('rich-editor.delete-short', 'Delete')}
          </button>
        )}
        {doc && (
          <button type="button" className="zre-templates__insert" onClick={insert}>
            {t('rich-editor.insert', 'Insert')}
          </button>
        )}
      </div>
    ) : null;
  };

  return (
    <SheetShell
      title={t('rich-editor.template-title', 'Templates')}
      container={container}
      size={fullScreen ? 'full' : 'large'}
      keyboard
      onBack={
        picked
          ? () => {
              returnTo.current = picked.template.id;
              show(null);
            }
          : undefined
      }
      onClose={close}
      translate={t}>
      <div
        ref={body}
        className="zre-templates__body"
        tabIndex={-1}
        aria-busy={(picked ? picked.state === 'loading' : listing.state === 'loading') || undefined}>
        {picked ? preview(picked) : list()}
      </div>
      {/* Always there, so a screen reader hears what came of a change. */}
      <p className="zre-templates__status" role="status">
        {said}
      </p>
      {picked && actions(picked)}
    </SheetShell>
  );
}
