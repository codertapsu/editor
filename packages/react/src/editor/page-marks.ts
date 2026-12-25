import {
  type CommentedPassage,
  type CommentMarks,
  commentMarks,
  type KeptPassage,
} from '@codertapsu/editor-render/comments';

import type { PassageMarks } from '../models/passage-marks.model.js';

import { createStore, type Store } from './store.js';

/** What a passage being commented on is marked under, before anybody has seen the comment. */
const HELD = 'zre-held';

/** The commented passages of a read view (editor-render's commentMarks), for the list of comments. */
export class PageMarks implements PassageMarks {
  public readonly found: Store<readonly string[]> = createStore<readonly string[]>([]);
  private marks: CommentMarks;
  private shown: readonly CommentedPassage[] = [];
  private held: KeptPassage | null = null;
  private current: string | null = null;

  /** `onPress`: a marked passage was pressed. */
  public constructor(
    private readonly root: HTMLElement,
    private readonly onPress: (id: string) => void,
  ) {
    this.marks = commentMarks(root, { onPress });
  }

  public show(passages: readonly CommentedPassage[]): void {
    this.shown = passages.map(({ id, anchor, quote }) => ({ id, anchor, quote }));
    this.draw();
  }

  public point(id: string | null): void {
    this.current = id;
    this.marks.point(id ?? (this.held ? HELD : null));
  }

  public reveal(id: string): void {
    this.marks.reveal(id);
  }

  public selected(): KeptPassage | null {
    return this.marks.selected();
  }

  public hold(passage: KeptPassage | null): void {
    this.held = passage;
    this.draw();
    this.point(this.current);
  }

  /** The read view was drawn anew. */
  public refresh(): void {
    this.marks.destroy();
    this.marks = commentMarks(this.root, { onPress: this.onPress });
    this.draw();
    this.point(this.current);
  }

  public destroy(): void {
    this.marks.destroy();
  }

  private draw(): void {
    const found = this.marks.show(this.held ? [...this.shown, { id: HELD, ...this.held }] : this.shown);
    this.found.set(found.filter((id) => id !== HELD));
  }
}
