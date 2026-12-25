import type { JSONContent } from '@tiptap/core';

import type { EditorTemplate } from './editor-template.model.js';

/**
 * The templates the host offers (EditorHost.templates), in the "+" sheet's
 * Templates and the "/" menu's Template, on the surfaces that offer them
 * (ProfileTools.templates): the editor lists them, shows the one picked
 * read-only, and puts it in. The host keeps them, on its server say; the
 * editor keeps none itself, and asks for the list each time the sheet
 * opens.
 */
export interface EditorTemplates {
  /**
   * The templates to offer, in the order to show them. It may fail: the
   * editor says so, and offers to try again. The sheet closed, the editor
   * no longer needs the answer, and aborts the request through `signal`:
   * reject with an AbortError then.
   */
  list(options: { signal: AbortSignal }): Promise<readonly EditorTemplate[]>;
  /**
   * The content of one the list left it out of, asked for as it is picked, by
   * its id: what `EditorTemplate.content` may be. It may fail, as `list` may;
   * `signal` aborts once another view is shown.
   */
  load?(id: string, options: { signal: AbortSignal }): Promise<JSONContent | string>;
  /**
   * Keeps a document as a template of the person's own, under the name they
   * gave it (at most 80 characters): a note's More options offer "Save as
   * template" then, and `list` answers it from then on, as `own`. What is
   * given is made to start from: its to-dos not done, and the people named in
   * it plain words, so that using it tells nobody. Resolve once it is kept.
   * An error whose name is `QuotaExceededError` says the person has as many as
   * they may, and has to delete one first; `TooLongError`, that the document
   * is longer than the host keeps; any other, that it could not be saved.
   * What the error says is never shown.
   */
  save?(template: { name: string; content: JSONContent }): Promise<unknown>;
  /** Gives one of the person's own (EditorTemplate.own) another name. Without it, none can be. */
  rename?(id: string, name: string): Promise<unknown>;
  /** Deletes one of the person's own, asked first. Without it, none can be. */
  remove?(id: string): Promise<unknown>;
}
