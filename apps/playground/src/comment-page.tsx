import { editorPlainText, isBlankDoc, RichEditor, type RichEditorHandle } from '@codertapsu/editor-react';
import type { JSONContent } from '@tiptap/core';
import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import '@codertapsu/editor-react/editor.css';
import './playground.css';

import { wireChrome } from './chrome';
import { host, people, placeholderIn } from './host';
import { useEditorLanguage } from './use-editor-language';

/**
 * The draft's key. An app makes one per thing being written and per person on the device: the item
 * commented on and the user's id, say.
 */
const DRAFT_KEY = 'playground.comment';

/**
 * A soft limit, as an app may set one on comments. The editor counts and shows how far over the
 * comment goes; the page holds Send back meanwhile, following the editor's own count.
 */
const CHARACTER_LIMIT = 280;

function CommentPage() {
  const language = useEditorLanguage();
  const handle = useRef<RichEditorHandle | null>(null);
  const [value, setValue] = useState<JSONContent | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const [sent, setSent] = useState<readonly string[]>([]);

  // An app sends the comment, and drops its draft once its server has it. The count as it is at
  // that moment: the one Send follows may be a moment behind the typing.
  const send = (): void => {
    if (!value || isBlankDoc(value) || (handle.current?.characterCount() ?? 0) > CHARACTER_LIMIT) {
      return;
    }
    setSent((list) => [...list, editorPlainText(value)]);
    handle.current?.clearDraft();
    handle.current?.setContent('');
    setValue(null);
  };

  return (
    <>
      <section className="pg-intro">
        <h1>A comment box</h1>
        <p>
          What you type here is kept in this browser until you send it: reload the page, or close it and come back, and
          it is still there. <code>draft</code> turns this on, and <code>clearDraft()</code> lets the draft go once the
          comment is sent. A comment may hold 280 characters (<code>characterLimit</code>): a counter shows from 224,
          and Send waits while the comment is longer.
        </p>
      </section>

      <section className="pg-panel pg-single" aria-labelledby="pg-comment-title" data-testid="composer">
        <h2 id="pg-comment-title" className="pg-panel-title">
          New comment
        </h2>
        <RichEditor
          profile="comment"
          host={host}
          mentions={people}
          draft={{ key: DRAFT_KEY }}
          characterLimit={CHARACTER_LIMIT}
          // The editor's own count, as the limit counts, and only when it changes: no count of the page's.
          onCharacterCountChange={(count) => setTooLong(count > CHARACTER_LIMIT)}
          onChange={setValue}
          onReady={(next) => {
            handle.current = next;
          }}
          placeholder={placeholderIn(language)}
          ariaLabel="Comment"
        />
        <div className="pg-controls">
          <button type="button" onClick={send} disabled={tooLong}>
            Send
          </button>
        </div>
        {sent.length > 0 && (
          <ol className="pg-sent" aria-label="Sent comments">
            {sent.map((text, index) => (
              <li key={index}>{text}</li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

wireChrome();
createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <CommentPage />
  </StrictMode>,
);
