import { docToDisplayHtml, richContentTexts } from '@codertapsu/editor-render';
import { type DragEvent as ReactDragEvent, useEffect, useMemo, useRef, useState } from 'react';

import { type CommentsSession, isOpen } from '../editor/comments-session.js';
import { answerIn, changeOf, NEW_THREAD } from '../editor/comments-store.js';
import { dateLocale, historyTime } from '../editor/host-times.js';
import { useStore } from '../editor/store.js';
import { useEditorHost } from '../editor-host.js';
import type { CommentPerson, CommentThread, PassageComment } from '../models/comment-thread.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';
import { readEditorValue } from '../rich-editor-value.js';

import { CommentComposer, whyNot } from './comment-composer.js';

/** The initial of somebody without a picture: the given name's, last in Vietnamese. */
const initialOf = (name: string): string => name.trim().split(/\s+/).at(-1)?.charAt(0) ?? '';

function Face({ person }: { person: CommentPerson | null }) {
  return person?.avatar ? (
    <img className="zre-suggest__avatar" src={person.avatar} alt="" referrerPolicy="no-referrer" />
  ) : (
    <span className="zre-suggest__avatar" aria-hidden="true">
      {initialOf(person?.name ?? '')}
    </span>
  );
}

/** When something was said: its time alone today, its day with it before that. */
function When({ at, locale }: { at: string | number; locale: string }) {
  const date = historyTime(at);
  if (!date) {
    return null;
  }
  const now = new Date();
  const today = date.toDateString() === now.toDateString();
  const said = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    ...(!today && { day: 'numeric', month: 'short' }),
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });

  return (
    <time className="zre-comments__when" dateTime={date.toISOString()}>
      {said.format(date)}
    </time>
  );
}

interface CommentProps {
  comment: PassageComment;
  /** Changes it, null where they may not; its words are a composer's meanwhile. */
  onEdit: (() => void) | null;
  onDelete: (() => void) | null;
  /** The composer that changes it. */
  editor: React.ReactNode;
  locale: string;
  translate: EditorTranslate;
}

function Comment({ comment, onEdit, onDelete, editor, locale, translate: t }: CommentProps) {
  const { author, content, createdAt, editedAt } = comment;
  const texts = useMemo(() => richContentTexts(t), [t]);
  // The renderer's markup alone goes in as HTML: docToDisplayHtml escapes every text and attribute it writes, and checks
  // every address again. Nothing of the host's goes in any other way than as text.
  const html = useMemo(() => docToDisplayHtml(readEditorValue(content), undefined, texts), [content, texts]);

  return (
    <article className="zre-comments__comment">
      <header className="zre-comments__head">
        <Face person={author} />
        <strong className="zre-comments__author">
          {author?.name ?? t('rich-editor.comment-somebody', 'Someone no longer here')}
        </strong>
        <When at={createdAt} locale={locale} />
        {editedAt != null && <span className="zre-comments__when">{t('rich-editor.comment-edited', 'edited')}</span>}
      </header>
      {editor ?? (
        <div className="zdoc-view zre-comments__words">
          <div className="zdoc" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      )}
      {!editor && (onEdit ?? onDelete) && (
        <div className="zre-comments__buttons zre-comments__buttons--own">
          {onEdit && (
            <button type="button" className="zre-comments__small" onClick={onEdit}>
              {t('rich-editor.comment-edit', 'Edit')}
            </button>
          )}
          {onDelete && (
            <button type="button" className="zre-comments__small" onClick={onDelete}>
              {t('rich-editor.comment-delete', 'Delete')}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

interface ThreadProps {
  thread: CommentThread;
  session: CommentsSession;
  /** Its passage is not in the text any more. */
  gone: boolean;
  reading: boolean;
  onShow: (id: string) => void;
  locale: string;
  translate: EditorTranslate;
}

/** Whether the focus came by the keyboard, as the browser tells it: an old one does not. */
function byKeyboard(target: Element): boolean {
  try {
    return target.matches(':focus-visible');
  } catch {
    return false;
  }
}

/** Of a longer thread that is not being read, the first comment and this many of the last ones show. */
const LAST_SHOWN = 1;

function Thread({ thread, session, gone, reading, onShow, locale, translate: t }: ThreadProps) {
  const { id, quote, comments } = thread;
  const { store } = session;
  const answer = answerIn(id);
  // What is being written in it: an answer, or a comment being changed, by its id. A draft left there is there again.
  const [writing, setWriting] = useState<string | null>(() => (store.drafts.has(answer) ? answer : null));
  const [asks, setAsks] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [says, setSays] = useState('');
  const open = isOpen(thread);
  const [first] = comments;
  const hidden = reading ? 0 : comments.length - 1 - LAST_SHOWN;
  const shown = hidden > 1 ? [first, ...comments.slice(-LAST_SHOWN)] : comments;

  const act = (done: Promise<unknown>) => {
    setBusy(true);
    setSays('');
    done.then(
      () => setBusy(false),
      (error: unknown) => {
        setBusy(false);
        setSays(whyNot(error, t));
      },
    );
  };
  // Resolved, it is out of the way: read no longer, so neither marked nor listed. Opened again, it is read.
  const settle = () => act(store.settle(id, open).then(() => (open ? session.read(null) : undefined)));
  // The first one goes with its thread: the answers to it would be about nothing.
  const mayDelete = (comment: PassageComment) => (comment === first ? thread.canDelete : comment.canDelete) ?? false;
  const remove = (comment: string) => {
    setAsks(null);
    act(comment === first?.id ? store.removeThread(id) : store.removeComment(id, comment));
  };

  return (
    <li
      className={`zre-comments__thread${reading ? ' zre-comments__thread--reading' : ''}`}
      data-thread={id}
      aria-current={reading || undefined}
      // Anywhere on it, or into it by the keyboard: what may be done with its comments shows then. Not as a button in it
      // is pressed: what is drawn anew under a mouse that is still down would take the click away from it.
      onClick={() => session.read(id)}
      onFocus={({ target }) => {
        if (byKeyboard(target)) {
          session.read(id);
        }
      }}>
      <button
        type="button"
        className="zre-comments__quote"
        title={gone ? undefined : t('rich-editor.comment-show', 'Show in the text')}
        aria-disabled={gone || undefined}
        onClick={() => {
          session.read(id);
          if (!gone) {
            onShow(id);
          }
        }}>
        {quote}
      </button>
      {gone && (
        <p className="zre-comments__gone">
          {t('rich-editor.comment-gone', 'These words are not in the text any more.')}
        </p>
      )}
      {shown.map((comment, index) =>
        comment ? (
          <div key={comment.id}>
            <Comment
              comment={comment}
              onEdit={reading && open && comment.canEdit ? () => setWriting(comment.id) : null}
              onDelete={reading && mayDelete(comment) ? () => setAsks(comment.id) : null}
              editor={
                writing === comment.id ? (
                  <CommentComposer
                    store={store}
                    draft={changeOf(comment.id)}
                    initial={comment.content}
                    label={t('rich-editor.comment-edit-field', 'Change the comment')}
                    submit={t('rich-editor.comment-save', 'Save')}
                    onSubmit={(content) => store.change(id, comment.id, content)}
                    onEnd={() => setWriting(null)}
                    translate={t}
                  />
                ) : null
              }
              locale={locale}
              translate={t}
            />
            {asks === comment.id && (
              <div
                className="zre-comments__asks"
                role="alertdialog"
                aria-label={t('rich-editor.comment-delete', 'Delete')}>
                <span>
                  {comment === first && comments.length > 1
                    ? t('rich-editor.comment-thread-delete-ask', 'Delete this comment and the replies to it?')
                    : t('rich-editor.comment-delete-ask', 'Delete this comment?')}
                </span>
                <button type="button" className="zre-comments__cancel" autoFocus onClick={() => setAsks(null)}>
                  {t('rich-editor.comment-keep', 'Keep')}
                </button>
                <button type="button" className="zre-comments__delete" onClick={() => remove(comment.id)}>
                  {t('rich-editor.comment-delete', 'Delete')}
                </button>
              </div>
            )}
            {index === 0 && hidden > 1 && (
              <button type="button" className="zre-comments__small" onClick={() => session.read(id)}>
                {t('rich-editor.comment-more', '{{ count }} more replies', { count: hidden })}
              </button>
            )}
          </div>
        ) : null,
      )}
      {writing === answer ? (
        <CommentComposer
          store={store}
          draft={answer}
          label={t('rich-editor.comment-reply-field', 'Write a reply')}
          submit={t('rich-editor.comment-send', 'Send')}
          onSubmit={(content) => store.answer(id, content)}
          onEnd={() => setWriting(null)}
          translate={t}
        />
      ) : (
        <div className="zre-comments__buttons">
          <button
            type="button"
            className="zre-comments__small"
            onClick={() => {
              session.read(id);
              setWriting(answer);
            }}>
            {t('rich-editor.comment-reply', 'Reply')}
          </button>
          {thread.canResolve && (
            <button
              type="button"
              className="zre-comments__small"
              aria-disabled={busy || undefined}
              onClick={busy ? undefined : settle}>
              {open ? t('rich-editor.comment-resolve', 'Resolve') : t('rich-editor.comment-reopen', 'Open again')}
            </button>
          )}
        </div>
      )}
      <p className="zre-comments__says" role="status">
        {says}
      </p>
    </li>
  );
}

interface CommentsListProps {
  session: CommentsSession;
  /** Goes to a thread's passage in the text. */
  onShow: (id: string) => void;
  translate: EditorTranslate;
}

/** What is dragged over a composer is the composer's, not the text's around it (React brings that its events too). */
const own = (event: ReactDragEvent) => event.stopPropagation();

/**
 * The comments on a text's passages: the open threads in the text's order,
 * those whose passage is gone after them, and the resolved ones behind a
 * button. A thread shows what it is about, what was said, and Reply and
 * Resolve; being read, all of it, with what may be done with each comment.
 * One begun on a passage is written at the top.
 */
export function CommentsList({ session, onShow, translate: t }: CommentsListProps) {
  const { store, marks } = session;
  const { threads, failed } = useStore(store.state);
  const { reading, writing } = useStore(session.view);
  const found = useStore(marks.found);
  const { i18n } = useEditorHost();
  const locale = dateLocale(i18n?.locale());
  const [resolvedToo, setResolvedToo] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const place = (id: string): number => (found.includes(id) ? found.indexOf(id) : found.length);
  const open = (threads ?? []).filter(isOpen).sort((a, b) => place(a.id) - place(b.id));
  const resolved = (threads ?? []).filter((thread) => !isOpen(thread));
  const showsResolved = resolvedToo || resolved.some(({ id }) => id === reading);
  const known = threads !== null;

  // The one being read, wherever it was chosen: in the text, in a notice.
  useEffect(() => {
    if (reading !== null && known) {
      [...(list.current?.querySelectorAll<HTMLElement>('[data-thread]') ?? [])]
        .find((each) => each.dataset['thread'] === reading)
        ?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [reading, known]);

  const draw = (each: readonly CommentThread[]) => (
    <ul className="zre-comments__list">
      {each.map((thread) => (
        <Thread
          key={thread.id}
          thread={thread}
          session={session}
          gone={isOpen(thread) && !found.includes(thread.id)}
          reading={thread.id === reading}
          onShow={onShow}
          locale={locale}
          translate={t}
        />
      ))}
    </ul>
  );

  return (
    <div ref={list} className="zre-comments" tabIndex={-1} onDragOver={own} onDrop={own}>
      {writing && (
        <div className="zre-comments__thread zre-comments__thread--reading">
          <p className="zre-comments__quote">{writing.quote}</p>
          <CommentComposer
            store={store}
            draft={NEW_THREAD}
            label={t('rich-editor.comment-write', 'Write a comment')}
            submit={t('rich-editor.comment-send', 'Send')}
            onSubmit={(content) => session.send(content)}
            onEnd={() => session.giveUp()}
            translate={t}
          />
        </div>
      )}
      {failed && (
        <div className="zre-comments__message" role="alert">
          <p>{t('rich-editor.comments-failed', "Couldn't load the comments.")}</p>
          <button type="button" className="zre-comments__small" onClick={() => void store.ask()}>
            {t('rich-editor.comments-retry', 'Try again')}
          </button>
        </div>
      )}
      {!known && !failed && (
        <p className="zre-comments__message">{t('rich-editor.comments-loading', 'Loading comments…')}</p>
      )}
      {known && open.length === 0 && !writing && (
        <p className="zre-comments__message">
          {t('rich-editor.comments-empty', 'No comments yet. Select some text to comment on it.')}
        </p>
      )}
      {open.length > 0 && draw(open)}
      {resolved.length > 0 && (
        <button
          type="button"
          className="zre-comments__small"
          aria-expanded={showsResolved}
          onClick={() => setResolvedToo(!showsResolved)}>
          {t('rich-editor.comments-resolved', 'Resolved ({{ count }})', { count: resolved.length })}
        </button>
      )}
      {showsResolved && draw(resolved)}
    </div>
  );
}
