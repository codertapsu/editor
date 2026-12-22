import type { JSONContent } from '@tiptap/core';

/**
 * A template the host offers (EditorTemplates.list): a run of blocks to
 * start from, which goes in where "+" or "/" was opened. Its name and
 * description are shown as text, never as markup.
 */
export interface EditorTemplate {
  /** The host's own: the editor tells templates apart by it. */
  id: string;
  /** What the list calls it. */
  name: string;
  /** A line under its name, saying what it is for. */
  description?: string;
  /**
   * What goes in. An object is a stored value: a document's JSON or an
   * envelope, read as readEditorValue reads one, so a template is cleaned as
   * any stored document is (an unsafe link, a node the editor does not know,
   * one nested too deep). A string is Markdown, read through the host's
   * Markdown (EditorHost.markdown) with its chips kept, `[An Nguyễn](user:an)`
   * say: without the host's Markdown, a template written in it is left out
   * of the list. A string is never HTML, as a stored value is (defaultValue,
   * setContent, writeEditorValue): read one kept as HTML with readEditorValue
   * first, and give the document it reads, or its tags go in as text.
   * Either way it goes in as the editor may write it now (its schema
   * ceiling), as a paste does, and its words as they are written: nothing in
   * them is filled in.
   */
  content: JSONContent | string;
}
