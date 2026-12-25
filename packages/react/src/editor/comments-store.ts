import type { KeptPassage } from '@codertapsu/editor-render/comments';
import type { JSONContent } from '@tiptap/core';

import type { CommentThread } from '../models/comment-thread.model.js';
import type { CommentsProvider } from '../models/comments-provider.model.js';

import { createStore, type Store } from './store.js';

/** What is known of the comments: null until the first answer. */
export interface CommentsState {
  threads: readonly CommentThread[] | null;
  /** The last question went unanswered: what is known stands. */
  failed: boolean;
}

/** What is written and not sent is kept under these (CommentsStore.drafts): a new thread's first comment, an answer, a change. */
export const NEW_THREAD = 'new';
export const answerIn = (thread: string): string => `answer ${thread}`;
export const changeOf = (comment: string): string => `change ${comment}`;

/** Changes that come together are asked about once. */
const TOGETHER = 250;

/**
 * The comments of one document as the host keeps them: asked for as this is
 * made, again whenever the host tells of a change (`subscribe`) and as the
 * page is shown again, and changed as the host answers. An answer that was on
 * its way while something was changed here is asked for anew: it may be from
 * before.
 */
export class CommentsStore {
  public readonly state: Store<CommentsState> = createStore<CommentsState>({ threads: null, failed: false });
  /**
   * What was written and not sent: kept while the page lasts, and let go of as it arrives, before anybody is told of
   * what came of it, since what shows it would show it once more.
   */
  public readonly drafts = new Map<string, JSONContent>();
  private asking: AbortController | null = null;
  /** Raised by each change made here. */
  private changes = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly stop: () => void;

  public constructor(public readonly provider: CommentsProvider) {
    this.stop = provider.subscribe?.(this.soon) ?? (() => undefined);
    document.addEventListener('visibilitychange', this.shown);
    void this.ask();
  }

  public destroy(): void {
    this.stop();
    clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.shown);
    this.asking?.abort();
  }

  /** Asks for all of them, now. */
  public readonly ask = async (): Promise<void> => {
    clearTimeout(this.timer);
    this.asking?.abort();
    const asking = new AbortController();
    this.asking = asking;
    const { changes } = this;
    try {
      const threads = await this.provider.list({ signal: asking.signal });
      if (asking.signal.aborted) {
        return;
      }
      if (changes === this.changes) {
        this.state.set({ threads, failed: false });
      } else {
        this.soon();
      }
    } catch {
      if (!asking.signal.aborted) {
        this.state.set({ ...this.state.get(), failed: true });
      }
    }
  };

  public async begin(passage: KeptPassage, content: JSONContent): Promise<CommentThread> {
    return this.put(await this.changing(this.provider.begin(passage, content)), NEW_THREAD);
  }

  public async answer(id: string, content: JSONContent): Promise<CommentThread> {
    return this.put(await this.changing(this.provider.answer(id, content)), answerIn(id));
  }

  public async change(id: string, comment: string, content: JSONContent): Promise<CommentThread> {
    return this.put(await this.changing(this.provider.change(id, comment, content)), changeOf(comment));
  }

  public async settle(id: string, resolved: boolean): Promise<CommentThread> {
    return this.put(await this.changing(this.provider.settle(id, resolved)));
  }

  public async removeComment(id: string, comment: string): Promise<void> {
    const left = await this.changing(this.provider.removeComment(id, comment));
    const known = this.state.get().threads?.find((thread) => thread.id === id);
    if (left) {
      this.put(left);
    } else if (known) {
      this.put({ ...known, comments: known.comments.filter((each) => each.id !== comment) });
    }
  }

  public async removeThread(id: string): Promise<void> {
    await this.changing(this.provider.removeThread(id));
    const { threads } = this.state.get();
    this.state.set({ threads: threads?.filter((thread) => thread.id !== id) ?? null, failed: false });
  }

  private async changing<T>(answer: Promise<T>): Promise<T> {
    this.changes += 1;
    try {
      return await answer;
    } finally {
      this.changes += 1;
    }
  }

  /** `sent`: the draft it was written as. */
  private put(thread: CommentThread, sent?: string): CommentThread {
    if (sent !== undefined) {
      this.drafts.delete(sent);
    }
    const threads = this.state.get().threads ?? [];
    const known = threads.some(({ id }) => id === thread.id);
    this.state.set({
      threads: known ? threads.map((each) => (each.id === thread.id ? thread : each)) : [...threads, thread],
      failed: false,
    });

    return thread;
  }

  private readonly soon = (): void => {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.ask(), TOGETHER);
  };

  private readonly shown = (): void => {
    if (document.visibilityState !== 'hidden') {
      this.soon();
    }
  };
}
