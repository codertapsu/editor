/**
 * The tools a surface offers beside writing: UI only, as core's
 * ProfileCapabilities says what a surface offers to insert. What a
 * document holds and how it shows are the same on every surface.
 */
export interface ProfileTools {
  /** AI help, where the host lends it and its Markdown (EditorHost.ai, EditorHost.markdown). */
  ai: boolean;
  /** Version history, where the host keeps versions (EditorHost.history). */
  history: boolean;
  /** Comments on the text's passages, where the host keeps them (EditorHost.comments). */
  comments: boolean;
  /** Copy, and Download or Share, as Markdown, where the host lends Markdown (EditorHost.markdown). */
  markdown: boolean;
  /** Printing, and saving as a PDF (More's "Print or save as PDF"), where the host lends it (EditorHost.print). */
  print: boolean;
  /** The outline of the headings (More's "Outline"), to see the text's shape and go to a heading. */
  outline: boolean;
  /** The keyboard's shortcuts with a mouse, the typing tips by touch (More's "Keyboard shortcuts", Mod-/). */
  shortcuts: boolean;
  /**
   * Words, characters and reading time: a status line under the text with a
   * mouse, and "Info" in More options on touch. A character limit is counted
   * on every profile, apart from this.
   */
  counts: boolean;
  /**
   * Find and replace (More's "Find", Mod-F): the find bar, in the dock's
   * place while it is open. Without it, Mod-F stays the browser's.
   */
  find: boolean;
  /** The host's to-do actions (EditorHost.todoActions), where it lends some: buttons while the caret is in a to-do. */
  todoActions: boolean;
  /** Templates in the "+" sheet and the "/" menu, where the host offers them (EditorHost.templates). */
  templates: boolean;
}
