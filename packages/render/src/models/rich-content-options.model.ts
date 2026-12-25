/** What the page lends renderRichContent, beyond the view's words. */
export interface RichContentOptions {
  /**
   * The address of what a chip points at (a task's page, a note, a person's
   * profile), for the chip to be a link there: tapped, reached with Tab,
   * opened in a new tab. Null, an address no link may have (a whole one, as
   * a link's: `https://…`), or an error thrown, and the chip is drawn as
   * without it.
   *
   * Asked for a person ('user'), a task, a note, an event, a project or a
   * drawing with an id of at most 128 characters, as EditorHost.openReference is. Both come from the document,
   * which whoever may write it wrote: check them, and encode the id, before
   * they go into an address.
   */
  referenceUrl?: (reference: { kind: string; id: string }) => string | null;
}
