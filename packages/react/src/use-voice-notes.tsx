import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { giveUpPlace } from './editor/insert-place.js';
import type { InsertPlace } from './models/insert-place.model.js';
import type { VoiceNotes } from './models/voice-notes.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';

type SheetCode = typeof import('./mobile/voice-sheet.js');

/**
 * The sheet's code, with what records: a chunk of its own, with its own
 * Vietnamese (addEditorWords), loaded when a recording may soon be asked for
 * (prepareVoiceSheet) or on the first press. One request, shared; one that
 * fails is forgotten, so the next press asks again. Once it is in, a press
 * goes through at once, and the microphone is asked for inside it, as some
 * web views want.
 */
let sheetCode: Promise<SheetCode> | null = null;

export function loadVoiceSheet(): Promise<SheetCode> {
  sheetCode ??= import(/* webpackChunkName: "editor-voice" */ './mobile/voice-sheet.js').then(
    (code) => {
      addEditorWords(code.VOICE_VI);

      return code;
    },
    (error: unknown) => {
      sheetCode = null;
      throw error;
    },
  );

  return sheetCode;
}

/** A recording may be asked for soon (the "+" sheet open, "/" typed): its code starts loading. */
export function prepareVoiceSheet(): void {
  loadVoiceSheet().then(undefined, () => undefined);
}

/** Whether this browser can record at all: some web views have no microphone to ask for, nor does a page without https. */
const canRecord = (): boolean =>
  typeof MediaRecorder === 'function' && typeof navigator.mediaDevices?.getUserMedia === 'function';

interface VoiceNotesOptions {
  /** The host's voice notes (EditorHost.voiceNotes); null for none. */
  voice: VoiceNotes | null;
  /** Whether the editor takes edits: a voice note is offered only then. */
  editable: boolean;
  /** A coarse pointer, a phone's or a tablet's: a recording ends there as the app is left. */
  touch: boolean;
  /** The editor's language: how a recording's name writes its day. */
  language: string;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Sends a recording and puts it in where `range` says, in place of the "/query" there, as a picked file goes in. */
  insert: (file: File, range: { from: number; to: number }) => void;
  /** The notice under the editor: a sheet that cannot load says so there. */
  notify: (text: string | null) => void;
  translate: EditorTranslate;
}

/** What the editor's root needs of voice notes: whether "+" and "/" offer them, the sheet, and what opens it. */
interface VoiceNotesOffer {
  offered: boolean;
  /** Whether the sheet is open, or its code on the way: the dock makes way meanwhile. */
  open: boolean;
  /** "+"'s or "/"'s entry: the sheet opens, and what is recorded lands at `place`. */
  show: (place: InsertPlace) => void;
  /** The sheet, once its code is in, where the root draws it. */
  view: ReactNode;
}

/**
 * Voice notes (EditorHost.voiceNotes) in "+" and "/": the entry opens the
 * sheet that records (mobile/voice-sheet.tsx), and the recording goes in as
 * a picked file does, at the place the entry was chosen at, followed through
 * every change made since. If the code cannot load, the notice says so, the
 * "/query" typed for it goes, and the next press asks again.
 */
export function useVoiceNotes(editor: Editor | null, options: VoiceNotesOptions): VoiceNotesOffer {
  const latest = useRef(options);
  latest.current = options;
  const [place, setPlace] = useState<InsertPlace | null>(null);
  const [Sheet, setSheet] = useState<SheetCode['VoiceSheet'] | null>(null);
  // The place followed now: a newer press, the sheet closing or the editor going lets go of it.
  const held = useRef<InsertPlace | null>(null);

  useEffect(
    () => () => {
      held.current?.stop();
      held.current = null;
    },
    [],
  );

  const { voice, editable, translate: t } = options;
  const offered = Boolean(editor && voice) && editable && canRecord();

  const close = () => {
    held.current?.stop();
    held.current = null;
    setPlace(null);
  };

  return {
    offered,
    open: place !== null,
    show: (at) => {
      close();
      if (!editor || editor.isDestroyed || !offered) {
        at.stop();

        return;
      }
      held.current = at;
      setPlace(at);
      loadVoiceSheet().then(
        (code) => setSheet(() => code.VoiceSheet),
        () => {
          if (held.current !== at) {
            return;
          }
          held.current = null;
          setPlace(null);
          giveUpPlace(editor, at);
          latest.current.notify(
            latest.current.translate(
              'rich-editor.voice-unavailable',
              "Couldn't open the recorder. Check your connection and try again.",
            ),
          );
        },
      );
    },
    view:
      place && voice && Sheet ? (
        <Sheet
          voice={voice}
          touch={options.touch}
          language={options.language}
          container={options.container}
          onInsert={(file) => {
            latest.current.insert(file, place.range());
            close();
          }}
          onClose={() => {
            close();
            editor?.commands.focus();
          }}
          translate={t}
        />
      ) : null,
  };
}
