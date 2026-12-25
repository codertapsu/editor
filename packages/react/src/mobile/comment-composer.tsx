import type { JSONContent } from '@tiptap/core';
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import type { CommentsStore } from '../editor/comments-store.js';
import type { RichEditorHandle } from '../models/rich-editor-handle.model.js';
import { RichEditor } from '../rich-editor.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';
import { isBlankDoc, readEditorValue } from '../rich-editor-value.js';

/** Why the host did not do it, in the editor's own words: by the error's name, never by its text. */
export function whyNot(error: unknown, t: EditorTranslate): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError') {
    return t('rich-editor.comment-not-allowed', "You can't comment here any more.");
  }
  if (name === 'QuotaExceededError') {
    return t('rich-editor.comment-full', 'There are as many comments here as there may be. Delete some to add more.');
  }
  if (name === 'TooLongError') {
    return t('rich-editor.comment-too-long', 'This comment is too long. Make it shorter.');
  }

  return t('rich-editor.comment-failed', "Couldn't do that. Check your connection and try again.");
}

interface CommentComposerProps {
  store: CommentsStore;
  /** What the words are kept under until they are sent (CommentsStore.drafts). */
  draft: string;
  /** What there is to begin with: the comment being changed. */
  initial?: unknown;
  /** Names the field, and stands in it while it is empty. */
  label: string;
  /** What the button that sends it says: Send, Save. */
  submit: string;
  /** Hands the words over; rejects where they did not arrive. */
  onSubmit: (content: JSONContent) => Promise<unknown>;
  /** It is over: sent, or called off. */
  onEnd: () => void;
  translate: EditorTranslate;
}

/**
 * Where a comment is written: an editor of its own, as a comment's is
 * anywhere, with "@" for the people the host lists. Ctrl or ⌘ and Enter send
 * it. Until it has arrived the words stay, here and as a draft, whatever is
 * closed meanwhile.
 */
export function CommentComposer(props: CommentComposerProps) {
  const { store, draft, initial, label, submit, onSubmit, onEnd, translate: t } = props;
  const [start] = useState<JSONContent>(() => store.drafts.get(draft) ?? readEditorValue(initial ?? ''));
  const content = useRef(start);
  const [blank, setBlank] = useState(() => isBlankDoc(start));
  const [files, setFiles] = useState(0);
  const [sending, setSending] = useState(false);
  const [says, setSays] = useState('');
  const handle = useRef<RichEditorHandle | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const refused = useRef(false);
  const status = useId();

  // It takes edits again: the caret goes back in, to try once more or to leave with Escape.
  useEffect(() => {
    if (!sending && refused.current) {
      refused.current = false;
      handle.current?.focus();
    }
  }, [sending]);

  const send = () => {
    if (blank || sending) {
      return;
    }
    if (files > 0) {
      setSays(t('rich-editor.comment-uploading', 'Wait until the files are in.'));

      return;
    }
    setSending(true);
    setSays('');
    onSubmit(content.current).then(onEnd, (error: unknown) => {
      refused.current = true;
      setSending(false);
      setSays(whyNot(error, t));
    });
  };
  // On its way down to the editor, which has a use of its own for these keys.
  const onKeyDownCapture = (event: ReactKeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      send();
    }
  };

  return (
    <div ref={field} className="zre-comments__composer" onKeyDownCapture={onKeyDownCapture}>
      <RichEditor
        profile="comment"
        defaultValue={start}
        placeholder={label}
        ariaLabel={label}
        readOnly={sending}
        mentions={store.provider.mentions}
        onChange={(doc) => {
          content.current = doc;
          store.drafts.set(draft, doc);
          setBlank(isBlankDoc(doc));
        }}
        onPendingUploadsChange={setFiles}
        onReady={(ready) => {
          handle.current = ready;
          // Asked for with a press: the caret goes in, though the text it is about has it, and all of it shows.
          ready?.focus();
          field.current?.scrollIntoView?.({ block: 'nearest' });
        }}
      />
      <p id={status} className="zre-comments__says" role="status">
        {says}
      </p>
      <div className="zre-comments__buttons">
        <button
          type="button"
          className="zre-comments__cancel"
          onClick={() => {
            store.drafts.delete(draft);
            onEnd();
          }}>
          {t('rich-editor.comment-cancel', 'Cancel')}
        </button>
        <button
          type="button"
          className="zre-comments__send"
          aria-disabled={blank || sending || undefined}
          aria-describedby={status}
          onClick={send}>
          {sending ? t('rich-editor.comment-sending', 'Sending…') : submit}
        </button>
      </div>
    </div>
  );
}
