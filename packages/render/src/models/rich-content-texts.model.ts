/**
 * The words the read view says itself, in the reader's language: labels on
 * its markup and on its interactive blocks, never the content's own words.
 * `{{ name }}` placeholders are filled where the words are used.
 */
export interface RichContentTexts {
  /** A table of contents' title, where its author gave none. */
  contents: string;
  /** A video without controls, paused: what pressing it does. */
  videoPlay: string;
  /** The same video, playing. */
  videoPause: string;
  /** A tab without a title: `{{ number }}`. */
  tab: string;
  /** What a carousel is, said after its contents (aria-roledescription). */
  carousel: string;
  /** What each of its slides is, said after its label (aria-roledescription). */
  slide: string;
  /** A slide's label: `{{ current }}` of `{{ total }}`. */
  slideLabel: string;
  /** The slide shown, said when it changes: `{{ current }}`, `{{ total }}`. */
  slideCount: string;
  /** The button to the slide before. */
  slidePrevious: string;
  /** The button to the slide after. */
  slideNext: string;
  /** A to-do's checkbox, its own line empty. */
  todoEmpty: string;
  /** A chip whose target the reader has no access to, in place of its title. */
  chipNoAccess: string;
  /** What a chip's target is, said after its title: a task that is done. */
  chipDone: string;
  /** One that is closed. */
  chipClosed: string;
  /** A day that has passed, on a to-do still open. */
  chipOverdue: string;
  /** The picture viewer's button that closes it. */
  viewerClose: string;
  /** Its button to the picture before. */
  viewerPrevious: string;
  /** Its button to the picture after. */
  viewerNext: string;
  /** Its button that zooms in. */
  viewerZoomIn: string;
  /** Its button that zooms out. */
  viewerZoomOut: string;
  /** Its button that shows the whole picture again. */
  viewerZoomReset: string;
  /**
   * The picture shown, the viewer's name, said when it changes:
   * `{{ current }}`, `{{ total }}`. Also a picture's name, where it has no
   * description, on the button it becomes.
   */
  viewerCount: string;
}
