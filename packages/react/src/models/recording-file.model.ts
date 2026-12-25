/** A sound file in the document, as speech to text is given it (VoiceNotes.transcribe). */
export interface RecordingFile {
  /** Its address, as the document holds it: what the host's upload gave for it. */
  url: string;
  /** Its name; null for one stored without. */
  name: string | null;
  /** How long it plays, in whole seconds, where its player knows by now. */
  seconds: number | null;
}
