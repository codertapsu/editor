import type { KeptPassage } from '@codertapsu/editor-render/comments';
import type { JSONContent } from '@tiptap/core';

import type { CommentThread } from '../models/comment-thread.model.js';
import type { CommentsProvider } from '../models/comments-provider.model.js';
import type { PassageMarks } from '../models/passage-marks.model.js';

import { CommentsStore, NEW_THREAD } from './comments-store.js';
import { createStore, type Store } from './store.js';

/** What of the comments somebody is at now. */
export interface CommentsView {
  /** The thread being read: its passage is marked more strongly. */
  reading: string | null;
  /** What a new thread is being written about, though nobody has seen it yet. */
  writing: KeptPassage | null;
}

export const isOpen = ({ resolvedAt }: CommentThread): boolean => resolvedAt === null || resolvedAt === undefined;

/**
 * The comments of one text while it is on the page: the host's threads
 * (CommentsStore), their passages marked in the text (PassageMarks), and
 * which of them is being read or written. It outlasts the list on the screen,
 * so that closing that by a slip loses nothing written.
 */
export class CommentsSession {
  public readonly store: CommentsStore;
  public readonly view: Store<CommentsView> = createStore<CommentsView>({ reading: null, writing: null });
  private readonly stop: () => void;

  public constructor(
    provider: CommentsProvider,
    public readonly marks: PassageMarks,
  ) {
    this.store = new CommentsStore(provider);
    this.stop = this.store.state.subscribe(this.mark);
  }

  public destroy(): void {
    this.stop();
    this.store.destroy();
    this.marks.destroy();
  }

  /** Reads one of them; null for none. */
  public read(reading: string | null): void {
    if (this.view.get().reading !== reading) {
      this.view.set({ ...this.view.get(), reading });
      this.mark();
      this.marks.point(reading);
    }
  }

  /** Begins one about a passage. What was written and not sent about another goes on with this one. */
  public begin(writing: KeptPassage): void {
    this.read(null);
    this.view.set({ reading: null, writing });
    this.marks.hold(writing);
  }

  /** Sends the first comment of the thread begun, and reads it. Rejects as the host does: it is still being written then. */
  public async send(content: JSONContent): Promise<void> {
    const { writing } = this.view.get();
    if (writing) {
      const { id } = await this.store.begin(writing, content);
      this.giveUp();
      this.read(id);
    }
  }

  /** The thread begun is off. */
  public giveUp(): void {
    this.store.drafts.delete(NEW_THREAD);
    this.view.set({ ...this.view.get(), writing: null });
    this.marks.hold(null);
  }

  /** The open threads' passages are marked, and a resolved one's while it is read. */
  private readonly mark = (): void => {
    const { reading } = this.view.get();
    const threads = this.store.state.get().threads ?? [];
    this.marks.show(threads.filter((thread) => isOpen(thread) || thread.id === reading));
  };
}
