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
   * Drops the draft kept for this editor (RichEditorProps.draft), and any
   * change still waiting to be saved, and ends a notice or offer of it: call
   * it once what was typed is sent or saved, before the editor is emptied or
   * taken out. With the editor gone by then, discardDraft() does the same.
   */
  clearDraft(): void;
  /**
   * A live note's editor only: whether every change made in it has reached
   * the server. True at once when nothing waits; else the server is asked,
   * and its answer awaited for up to `timeout` ms. False while changes wait
   * for a connection that may still come; true once the session is over for
   * good, when staying could not get them there either.
   */
  changesReached?(timeout: number): Promise<boolean>;
}
