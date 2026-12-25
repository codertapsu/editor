import type { Editor } from '@tiptap/react';
import { type RefObject, useEffect, useMemo, useRef } from 'react';

import { createSpeechToText, type SpeechToText } from './editor/speech-runs.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { VoiceNotes } from './models/voice-notes.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';

type TranscribeCode = typeof import('./editor/transcribe.js');

/**
 * What turns a recording into text, a chunk of its own with its own
 * Vietnamese (addEditorWords), loaded by the first press: most notes have no
 * recording. One request, shared; one that fails is forgotten, so the next
 * press asks again.
 */
let transcribeCode: Promise<TranscribeCode> | null = null;

function loadTranscribe(): Promise<TranscribeCode> {
  transcribeCode ??= import(/* webpackChunkName: "editor-transcribe" */ './editor/transcribe.js').then(
    (code) => {
      addEditorWords(code.TRANSCRIBE_VI);

      return code;
    },
    (error: unknown) => {
      transcribeCode = null;
      throw error;
    },
  );

  return transcribeCode;
}

interface SpeechToTextOptions {
  /** The host's voice notes now: with none, or none that `transcribe`, no file offers it. */
  voice: VoiceNotes | undefined;
  /** Whether the editor takes edits: "To text" is offered only then. */
  editable: boolean;
  notify: (notice: EditorNotice | null) => void;
  /** The editor's words now. */
  translate: RefObject<EditorTranslate>;
}

/**
 * Speech to text for the editor's sound files (VoiceNotes.transcribe): what
 * their views are built with, once, before the editor is; and what keeps it
 * up to date, as the host lends it, takes it back, or the editor stops taking
 * edits. What a press does is its chunk's (editor/transcribe.ts).
 */
export function useSpeechToText(options: SpeechToTextOptions): {
  speech: SpeechToText;
  /** The editor, once it is built. */
  attach: (editor: Editor | null) => void;
} {
  const latest = useRef(options);
  latest.current = options;
  const editor = useRef<Editor | null>(null);
  const speech = useMemo(
    () =>
      createSpeechToText({
        words: () => {
          const t = latest.current.translate.current;

          return {
            offer: t('rich-editor.transcribe', 'Turn into text'),
            working: t('rich-editor.transcribe-working', 'Turning it into text…'),
            cancel: t('rich-editor.upload-cancel', 'Cancel'),
          };
        },
        press: (url, seconds) => {
          loadTranscribe().then(
            (code) => {
              const { voice, editable } = latest.current;
              const current = editor.current;
              if (current && !current.isDestroyed && voice?.transcribe && editable) {
                void code.transcribe(url, seconds, {
                  editor: current,
                  runs: speech.runs,
                  voice,
                  notify: (notice) => latest.current.notify(notice),
                  translate: () => latest.current.translate.current,
                });
              }
            },
            () =>
              latest.current.notify({
                text: latest.current.translate.current(
                  'rich-editor.transcribe-failed',
                  "Couldn't turn this recording into text. Try again.",
                ),
                undo: false,
              }),
          );
        },
      }),
    [],
  );
  const offered = options.editable && typeof options.voice?.transcribe === 'function';
  useEffect(() => {
    if (speech.offered.get() !== offered) {
      speech.offered.set(offered);
    }
  }, [speech, offered]);

  return { speech, attach: (next) => (editor.current = next) };
}
