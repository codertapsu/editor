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
   * change still waiting to be saved, and ends a notice of it: call it once
   * what was typed is sent or saved, before the editor is emptied or taken
   * out. With the editor gone by then, call discardDraft() instead.
   *
   * An older draft, offered above the text and not answered yet, is not what
   * was sent: it stays, and is offered until it is answered, here or the next
   * time. discardDraft() drops that one too.
   */
  clearDraft(): void;
  /**
   * Opens Version history, for a host that offers it from its own menu as
   * More options does: also while the editor takes no edits, when the sheet
   * shows each version with Copy text, and no Restore or Save. False, with
   * nothing opened, without the host's `history`, or on a surface that
   * offers none (a comment, a description). Once the sheet closes, focus goes
   * back to what had it as it opened: the host's own button, say.
   */
  openHistory(): boolean;
  /**
   * Opens the comments on the note's passages, at one thread where the host
   * names it: from a notice's link, or the page's own button, also while the
   * editor takes no edits. They open once they have loaded. False, with
   * nothing opened, without the host's `comments`, or on a surface that offers
   * none (a comment, a description).
   */
  openComments(threadId?: string): boolean;
  /**
   * Prints the document, or saves it as a PDF, for a host that offers it from
   * its own menu as More options does: also while the editor takes no edits.
   * False, with nothing printed, without the host's `print`, or on a surface
   * that offers none (a comment, a description).
   */
  print(): boolean;
  /**
   * The document's characters as the characterLimit counts them, editor-core's
   * docStats: so a host can check before sending, with no count of its own.
   * Only the text blocks that changed since the last count are counted again.
   */
  characterCount(): number;
  /**
   * How many files are on their way into the document now, as
   * RichEditorProps.onPendingUploadsChange counts them: what is saved now
   * misses them.
   */
  pendingUploads(): number;
  /**
   * A live note's editor only: whether every change made in it has reached
   * the server. True at once when nothing waits; else the server is asked,
   * and its answer awaited for up to `timeout` ms. False while changes wait
   * for a connection that may still come; true once the session is over for
   * good, when staying could not get them there either.
   */
  changesReached?(timeout: number): Promise<boolean>;
}
