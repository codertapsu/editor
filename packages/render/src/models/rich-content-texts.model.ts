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
}
