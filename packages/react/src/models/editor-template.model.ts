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
   * One the person keeps themselves (EditorTemplates.save): listed first, and
   * theirs to rename and delete, where the host lends that.
   */
  own?: boolean;
  /**
   * What goes in. An object is a stored value: a document's JSON or an
   * envelope, read as readEditorValue reads one, so a node the editor does
   * not know, or one nested too deep, is dealt with as in any stored
   * document. One in an envelope written for a newer schema than this
   * build's cannot be used, since only what this build reads of it would go
   * in. A string is Markdown, read through the host's Markdown
   * (EditorHost.markdown) with its chips kept, `[An Nguyễn](user:an)` say:
   * without the host's Markdown, a template written in it is left out of the
   * list. A string is never HTML, as a stored value is (defaultValue,
   * setContent, writeEditorValue): read one kept as HTML with readEditorValue
   * first, and give the document it reads, or its tags go in as text.
   * Either way it is then cleaned as a paste of it would be: a link,
   * a picture, a video or a file whose address is unsafe loses it (the
   * picture and the video go, the link's and the file's words stay), as
   * does an embed, and a bare host or email address gets its scheme. It goes
   * in as the editor may write it now (its schema ceiling), as a paste does,
   * and its words as they are written: nothing in them is filled in.
   *
   * Left out where the list does not bring it (a server that answers names
   * alone, say): EditorTemplates.load is asked for it as the template is
   * picked. Without `load`, a template that has none is left out of the list.
   */
  content?: JSONContent | string;
}
