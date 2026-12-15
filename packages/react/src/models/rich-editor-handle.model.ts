import type { JSONContent } from '@tiptap/core';

import type { RichEditorInsertResult } from './rich-editor-insert-result.model.js';

/** What a host calls on a mounted editor. */
export interface RichEditorHandle {
  /** Replace the document without reporting a change (an external write). */
  setContent(value: unknown): void;
  getJSON(): JSONContent;
  focus(): void;
  blur(): void;
  /** Insert at the caret (or at the end when the editor never had focus). */
  insertContent(content: string | JSONContent | JSONContent[]): RichEditorInsertResult;
  /**
   * A live note's editor only: whether every change made in it has reached
   * the server. True at once when nothing waits; else the server is asked,
   * and its answer awaited for up to `timeout` ms. False while changes wait
   * for a connection that may still come; true once the session is over for
   * good, when staying could not get them there either.
   */
  changesReached?(timeout: number): Promise<boolean>;
}
