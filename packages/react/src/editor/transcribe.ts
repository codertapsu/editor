import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { AiRunError } from '../ai-run-error.js';
import type { EditorNotice } from '../models/editor-notice.model.js';
import type { VoiceNotes } from '../models/voice-notes.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { composed } from './after-composition.js';
import type { SpeechToText } from './speech-runs.js';
import { closeUndoStep } from './undo-step.js';
import { undoState } from './y-keys.js';

/**
 * This chunk's own Vietnamese, which the code that loads it
 * (use-speech-to-text.ts) adds to the editor's words as it comes
 * (addEditorWords says why).
 */
export { TRANSCRIBE_VI } from '../i18n/transcribe-vi.js';

export interface TranscribeOptions {
  editor: Editor;
  runs: SpeechToText['runs'];
  /** The host's voice notes, as it lends them: `transcribe` is called on them. */
  voice: VoiceNotes;
  notify: (notice: EditorNotice | null) => void;
  /** The editor's words now: the language may change while it works. */
  translate: () => EditorTranslate;
}

/** Where the first sound file at this address is, and it; null once it is gone. */
function fileAt(doc: ProseMirrorNode, url: string): { pos: number; node: ProseMirrorNode } | null {
  let found: { pos: number; node: ProseMirrorNode } | null = null;
  doc.descendants((node, pos) => {
    if (!found && node.type.name === 'file' && node.attrs['src'] === url) {
      found = { pos, node };
    }

    return !found;
  });

  return found;
}

/**
 * Puts the words right below the recording, a paragraph for each line (every
 * block that may hold a file may hold those): one step, closed off on both
 * sides, so that one Undo takes them away alone. The caret stays where it
 * is. False where the recording is gone.
 */
function putBelow(editor: Editor, url: string, lines: readonly string[]): boolean {
  const { state } = editor;
  const paragraph = state.schema.nodes['paragraph'];
  const file = fileAt(state.doc, url);
  if (!paragraph || !file) {
    return false;
  }
  const words = lines.map((line) => paragraph.create(null, state.schema.text(line)));
  undoState(state)?.undoManager.stopCapturing();
  editor.view.dispatch(
    closeHistory(state.tr.insert(file.pos + file.node.nodeSize, words)).setMeta('preventAutolink', true),
  );
  closeUndoStep(editor);

  return true;
}

/**
 * Turns the sound file at `url` into text (VoiceNotes.transcribe), one run a
 * file at a time: while it works, the file's own line says so and offers
 * Cancel, which aborts it, as the editor's going does. The words go in below
 * the recording (putBelow), found again by its address wherever it is by
 * then, once no word is being composed; the notice says what came of it,
 * with Undo, and never in an error's own words, but for the host's own
 * sentence where it limits this now (AiRunError).
 */
export async function transcribe(url: string, seconds: number | null, options: TranscribeOptions): Promise<void> {
  const { editor, runs, voice, notify } = options;
  if (runs.get().has(url)) {
    return;
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const name: unknown = fileAt(editor.state.doc, url)?.node.attrs['name'];
  const t: EditorTranslate = (...word) => options.translate()(...word);
  const say = (text: string, undo = false) => notify({ text, undo });
  runs.set(new Map(runs.get()).set(url, { cancel }));
  editor.on('destroy', cancel);
  notify(null);
  const recording = { url, name: typeof name === 'string' && name ? name : null, seconds };
  // A host that ignores the signal is not waited for once it aborts.
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
  });
  try {
    const answer: unknown = await Promise.race([voice.transcribe?.(recording, { signal: controller.signal }), aborted]);
    const lines = (typeof answer === 'string' ? answer : '')
      .split(/[\r\n]+/)
      .map((line) => line.trim())
      .filter(Boolean);
    await Promise.race([composed(editor), aborted]);
    if (lines.length === 0) {
      say(t('rich-editor.transcribe-empty', 'No words were heard in this recording.'));
    } else if (!editor.isEditable) {
      say(t('rich-editor.not-editable-now', "This can't be edited right now."));
    } else if (putBelow(editor, url, lines)) {
      say(t('rich-editor.transcribe-done', 'The words are below the recording.'), true);
    } else {
      say(t('rich-editor.transcribe-gone', "The recording isn't here any more, so its words weren't added."));
    }
  } catch (error) {
    if (editor.isDestroyed || (error as { name?: unknown } | null)?.name === 'AbortError') {
      return;
    }
    const own = error instanceof AiRunError && (error.kind === 'busy' || error.kind === 'off') ? error.message : '';
    if (own) {
      say(own);
    } else if (error instanceof AiRunError && error.kind === 'off') {
      say(t('rich-editor.transcribe-off', "Turning speech into text isn't available."));
    } else if (error instanceof AiRunError && error.kind === 'busy') {
      say(t('rich-editor.transcribe-busy', 'Too many recordings are being turned into text now. Try again later.'));
    } else {
      say(t('rich-editor.transcribe-failed', "Couldn't turn this recording into text. Try again."));
    }
  } finally {
    editor.off('destroy', cancel);
    const left = new Map(runs.get());
    left.delete(url);
    runs.set(left);
  }
}
