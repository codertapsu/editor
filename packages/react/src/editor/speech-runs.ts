import { createStore, type Store } from './store.js';

/** A sound file being turned into text: what takes it back. */
export interface SpeechRun {
  cancel: () => void;
}

/**
 * What an editor's sound files are drawn with where the host turns speech
 * into text (VoiceNotes.transcribe): read by each as it is drawn, and told
 * when any of it changes, which changes no node ProseMirror would draw
 * again.
 */
export interface SpeechToText {
  /** Whether "To text" is offered now: the host lends it, and the editor takes edits. */
  offered: Store<boolean>;
  /** The files under way, by address. A view may go and come back meanwhile, as a collaborator changes its block. */
  runs: Store<ReadonlyMap<string, SpeechRun>>;
  words: () => { offer: string; working: string; cancel: string };
  /** "To text" on a file, by its address; `seconds`, how long it plays, where its player knows. */
  press: (url: string, seconds: number | null) => void;
}

/** One editor's, made before the editor is: what it says, and what a press does, are the root's (useSpeechToText). */
export const createSpeechToText = (parts: Pick<SpeechToText, 'press' | 'words'>): SpeechToText => ({
  offered: createStore(false),
  runs: createStore<ReadonlyMap<string, SpeechRun>>(new Map()),
  ...parts,
});
