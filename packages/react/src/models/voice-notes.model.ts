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
}
