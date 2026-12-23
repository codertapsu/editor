import { SCHEMA_VERSION } from '@codertapsu/editor-core';
import { RichEditor, type RichEditorProfile, readEditorValue, writeEditorValue } from '@codertapsu/editor-react';
import type { JSONContent } from '@tiptap/core';
import { StrictMode, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';

import '@codertapsu/editor-react/editor.css';
import '@codertapsu/editor-render/content.css';
import './playground.css';

import { wireChrome } from './chrome';
import {
  editorPageHost,
  NEXT_AI_ANSWERS,
  nextAiAnswer,
  onNextAiAnswerChange,
  people,
  placeholderIn,
  setNextAiAnswer,
  setTodoActionOutcome,
  TODO_OUTCOMES,
  todoActionOutcome,
  versions,
} from './host';
import { ReadView } from './read-view';
import { sampleDocument } from './sample';
import { param, rememberParam } from './settings';
import { forgetUploads } from './uploads';
import { useEditorLanguage } from './use-editor-language';

/** Where the page keeps the document between visits, as its stored value. */
const KEPT = 'playground.document';
const PROFILES: readonly RichEditorProfile[] = ['note', 'comment', 'description'];
const SCHEMAS = ['1', String(SCHEMA_VERSION)] as const;

const keptDocument = (): JSONContent => {
  const kept = localStorage.getItem(KEPT);
  return kept === null ? sampleDocument() : readEditorValue(kept);
};

/** `value`, once it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

function EditorPage() {
  const language = useEditorLanguage();
  const [profile, setProfile] = useState<RichEditorProfile>(() => param('profile', PROFILES) ?? 'note');
  const [schema, setSchema] = useState(() => Number(param('schema', SCHEMAS) ?? SCHEMA_VERSION));
  const [readOnly, setReadOnly] = useState(() => param('readonly', ['1']) === '1');
  const [todoOutcome, setTodoOutcome] = useState(todoActionOutcome);
  const [doc, setDoc] = useState(keptDocument);
  // What the next run of AI help does: back to its scripted answer once used up.
  const aiNext = useSyncExternalStore(onNextAiAnswerChange, nextAiAnswer);
  // A new editor after Start over; a new profile builds one too.
  const [build, setBuild] = useState(0);

  const settled = useSettled(doc, 300);
  // What an app would store, and what its readers get: schema-2 blocks lowered for schema 1.
  const stored = useMemo(() => writeEditorValue(settled, schema), [settled, schema]);
  useEffect(() => {
    localStorage.setItem(KEPT, writeEditorValue(settled, SCHEMA_VERSION));
  }, [settled]);
  // A version kept now (Save this version, or before a restore) is of the document as it is.
  useEffect(() => {
    versions.follow(doc);
  }, [doc]);

  const startOver = (): void => {
    localStorage.removeItem(KEPT);
    void forgetUploads();
    setDoc(sampleDocument());
    setBuild((count) => count + 1);
  };

  return (
    <>
      <section className="pg-intro">
        <h1>The editor</h1>
        <p>
          One surface for the mouse and for the on-screen keyboard. On a phone, the toolbar docks on the keyboard; with
          a mouse it sits above the editor, and notes add a &ldquo;/&rdquo; menu and a toolbar over selected text. Find,
          in More options (&#8943;) or with Ctrl+F (&#8984;F on a Mac), finds and replaces in a note. Write with AI (✨)
          answers from a script here, and sends nothing anywhere. Uploads stay in this browser. The document is kept
          here between visits.
        </p>
      </section>

      <div className="pg-controls" role="group" aria-label="Editor settings">
        <label>
          Profile
          <select
            value={profile}
            onChange={(event) => {
              const next = event.target.value as RichEditorProfile;
              setProfile(next);
              rememberParam('profile', next === 'note' ? null : next);
            }}>
            <option value="note">Note: every block</option>
            <option value="comment">Comment</option>
            <option value="description">Description</option>
          </select>
        </label>
        <label>
          Writes schema
          <select
            value={schema}
            onChange={(event) => {
              const next = Number(event.target.value);
              setSchema(next);
              rememberParam('schema', next === SCHEMA_VERSION ? null : String(next));
            }}>
            <option value={SCHEMA_VERSION}>{SCHEMA_VERSION}: the newest</option>
            <option value={1}>1: for older readers</option>
          </select>
        </label>
        <label className="pg-check">
          <input
            type="checkbox"
            checked={readOnly}
            onChange={(event) => {
              setReadOnly(event.target.checked);
              rememberParam('readonly', event.target.checked ? '1' : null);
            }}
          />
          Read-only
        </label>
        <label>
          To-do action
          <select
            value={todoOutcome}
            onChange={(event) => {
              const next = TODO_OUTCOMES.find((outcome) => outcome === event.target.value) ?? 'succeed';
              setTodoActionOutcome(next);
              setTodoOutcome(next);
            }}>
            <option value="succeed">Makes the task</option>
            <option value="fail">Fails</option>
            <option value="cancel">Is cancelled</option>
          </select>
        </label>
        <label>
          Next AI answer
          <select
            value={aiNext ?? ''}
            onChange={(event) => setNextAiAnswer(NEXT_AI_ANSWERS.find((kind) => kind === event.target.value) ?? null)}>
            <option value="">An answer</option>
            <option value="pictures">An answer with pictures from elsewhere</option>
            <option value="busy">Busy, with a wait</option>
            <option value="unavailable">Unavailable</option>
            <option value="off">Off here</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        <button type="button" onClick={startOver}>
          Start over
        </button>
      </div>

      <div className="pg-columns">
        <section className="pg-panel" aria-labelledby="pg-editor-title">
          <h2 id="pg-editor-title" className="pg-panel-title">
            Editor
          </h2>
          <RichEditor
            key={`${profile}-${build}`}
            defaultValue={doc}
            onChange={setDoc}
            profile={profile}
            host={editorPageHost}
            mentions={people}
            schemaCeiling={() => schema}
            readOnly={readOnly}
            placeholder={placeholderIn(language)}
            ariaLabel="Document"
          />
        </section>
        <section className="pg-panel" aria-labelledby="pg-read-title">
          <h2 id="pg-read-title" className="pg-panel-title">
            Read view
          </h2>
          <ReadView value={stored} language={language} />
        </section>
      </div>

      <details className="pg-stored">
        <summary>Stored value: {stored.length.toLocaleString('en')} characters of HTML</summary>
        <pre data-testid="stored-value">{stored}</pre>
      </details>
    </>
  );
}

wireChrome();
createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <EditorPage />
  </StrictMode>,
);
