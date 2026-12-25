import type { RecordingFile } from './recording-file.model.js';

/**
 * Voice notes (EditorHost.voiceNotes): what a person records with the
 * microphone goes in as a file block that plays where it is.
 */
export interface VoiceNotes {
  /**
   * Asked just before the editor opens the microphone: the app's own way to
   * it, where the browser's question is not enough (a mini app's permission,
   * a consent of the app's). Resolves to whether it may be opened; false, or
   * a rejection, and the sheet says the microphone is not allowed, with Try
   * again. Without it, the browser alone asks.
   */
  allow?: () => Promise<boolean>;
  /** The longest a recording may be, in seconds: it ends by itself then. 300 when left out. */
  maxSeconds?: number;
  /**
   * Speech to text: with it, a sound file in a text that takes edits offers
   * "To text", whoever recorded it, and the words go in right below it, a
   * paragraph for each line, as one step that Undo takes back.
   *
   * It is given the file as the document holds it, and a signal that aborts
   * as the person presses Cancel, or the editor goes. Nothing is asked for
   * before the press, so a host may ask for a consent of its own here:
   * reject with an AbortError where they say no, and nothing is said.
   * Resolve with the words, '' where nobody speaks, which the editor says.
   * Reject with an AiRunError where the host limits it now, or it is off
   * (its message is shown, as AI help shows it); any other error says that
   * it failed, never in the error's own words. Read as each sound file is
   * drawn, and again as the host lends it or takes it back.
   */
  transcribe?: (recording: RecordingFile, options: { signal: AbortSignal }) => Promise<string>;
}
