import type { CommentPerson, CommentsProvider, CommentThread, PassageComment } from '@codertapsu/editor-react';
import type { JSONContent } from '@tiptap/core';

import { param } from './settings';

const ME: CommentPerson = { id: 'me', name: 'You' };
const MAI: CommentPerson = { id: 'mai', name: 'Mai Anh' };

const said = (text: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

/** Kept as a server would keep them: every reader of the page's document sees the same. */
type Kept = Omit<CommentThread, 'comments'> & { comments: PassageComment[] };

/**
 * Made-up comments on the page's document, for as long as the page is open: two there from the
 * start, one of them resolved, over a made-up server that takes a third of a second. `?comments=fail`
 * in the address makes it say no to whatever is written, `full` that there are as many as may be;
 * `elsewhere` adds three of yours that no editor of ours has written.
 */
function madeUpComments(mentions: CommentsProvider['mentions']): CommentsProvider {
  const asked = param('comments', ['fail', 'full', 'elsewhere']);
  const refusal = asked === 'elsewhere' ? null : asked;
  const threads: Kept[] = [
    {
      id: 't1',
      anchor: '',
      quote: 'Everything here can be edited.',
      resolvedAt: null,
      canResolve: true,
      canDelete: true,
      comments: [
        { id: 'c1', author: MAI, content: said('Can a reader comment on it too?'), createdAt: minutesAgo(95) },
        {
          id: 'c2',
          author: ME,
          content: said('Yes: nothing of a comment is in the document.'),
          createdAt: minutesAgo(80),
          canEdit: true,
          canDelete: true,
        },
      ],
    },
    {
      id: 't2',
      anchor: '',
      quote: 'gõ được tiếng Việt',
      resolvedAt: minutesAgo(1500),
      canResolve: true,
      canDelete: false,
      comments: [{ id: 'c3', author: MAI, content: said('Đã thử, chạy tốt.'), createdAt: minutesAgo(2000) }],
    },
  ];
  const listeners = new Set<() => void>();
  let made = 0;

  const answer = async <T>(value: () => T, writes = true): Promise<T> => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (writes && refusal !== null) {
      throw refusal === 'full' ? Object.assign(new Error('Full'), { name: 'QuotaExceededError' }) : new Error('No');
    }
    const answered = value();
    if (writes) {
      listeners.forEach((listener) => listener());
    }

    return structuredClone(answered);
  };
  const mine = (content: JSONContent): PassageComment => ({
    id: `c-${(made += 1)}`,
    author: ME,
    content,
    createdAt: new Date().toISOString(),
    canEdit: true,
    canDelete: true,
  });
  if (asked === 'elsewhere') {
    // Our editor leaves an empty line after a last block that is no paragraph. These have none.
    const paragraph = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const ends: Record<string, JSONContent> = {
      quote: { type: 'blockquote', content: [paragraph('As somebody said')] },
      picture: { type: 'image', attrs: { src: `${import.meta.env.BASE_URL}samples/dawn.svg`, alt: 'Dawn' } },
      list: { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('One thing')] }] },
    };
    threads[0]?.comments.push(
      ...Object.entries(ends).map(([name, end]) =>
        mine({ type: 'doc', content: [paragraph(`This ends with a ${name}.`), end] }),
      ),
    );
  }
  const find = (id: string): Kept => {
    const thread = threads.find((each) => each.id === id);
    if (!thread) {
      throw new Error('There is no such thread');
    }

    return thread;
  };

  return {
    mentions,
    list: () => answer(() => threads, false),
    begin: (passage, content) =>
      answer(() => {
        const thread: Kept = {
          id: `t-${(made += 1)}`,
          ...passage,
          resolvedAt: null,
          canResolve: true,
          canDelete: true,
          comments: [mine(content)],
        };
        threads.push(thread);

        return thread;
      }),
    answer: (id, content) =>
      answer(() => {
        const thread = find(id);
        thread.comments.push(mine(content));
        thread.resolvedAt = null;

        return thread;
      }),
    change: (id, comment, content) =>
      answer(() => {
        const thread = find(id);
        thread.comments = thread.comments.map((each) =>
          each.id === comment ? { ...each, content, editedAt: new Date().toISOString() } : each,
        );

        return thread;
      }),
    settle: (id, resolved) =>
      answer(() => Object.assign(find(id), { resolvedAt: resolved ? new Date().toISOString() : null })),
    removeComment: (id, comment) =>
      answer(() => {
        const thread = find(id);
        thread.comments = thread.comments.filter((each) => each.id !== comment);

        return thread;
      }),
    removeThread: (id) =>
      answer(() => {
        threads.splice(threads.indexOf(find(id)), 1);
      }),
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}

let comments: CommentsProvider | null = null;

/** The page's comments: the same for its editor and its read view. */
export const pageComments = (mentions?: CommentsProvider['mentions']): CommentsProvider =>
  (comments ??= madeUpComments(mentions));
