/**
 * What a host offers as a person goes into the text (MentionSource.onPick):
 * a line under the editor, on a phone in a bar by the thumb, with a button.
 * It goes after ten seconds, or as another line takes its place.
 */
export interface MentionOffer {
  /** What is said: "Mai Võ can't open this note yet." */
  text: string;
  /** The button's words: "Let them see it". */
  label: string;
  /** Called as the button is pressed. What it gives back is said next: "Mai Võ can see it once you save." */
  run: () => string | void;
}
