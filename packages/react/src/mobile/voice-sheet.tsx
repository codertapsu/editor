import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  recordVoice,
  VOICE_MAX_SECONDS,
  voiceExtension,
  type VoiceFailure,
  type VoiceRecording,
} from '../editor/voice-recorder.js';
import type { VoiceNotes } from '../models/voice-notes.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { SheetShell } from './sheet-shell.js';

export { VOICE_VI } from '../i18n/voice-vi.js';

interface VoiceSheetProps {
  voice: VoiceNotes;
  /** On a phone, or a tablet: a recording ends as the app is left, which takes the microphone away. */
  touch: boolean;
  /** The editor's language: how the file's name writes the day. */
  language: string;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** The recording, to put in. */
  onInsert: (file: File) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

type Phase =
  | { kind: 'asking' }
  | { kind: 'recording' }
  | { kind: 'recorded'; recording: Blob; seconds: number; cut: boolean; address: string }
  | { kind: 'failed'; why: VoiceFailure };

const pad = (value: number): string => String(value).padStart(2, '0');

/** Seconds as a clock writes them: "0:07", "12:30". */
const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${pad(Math.floor(seconds % 60))}`;

/** The day and the time a recording's file is named by, with nothing a file's name cannot have. */
function dayAndTime(now: Date, language: string): string {
  const day = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())];

  return `${(language === 'vi' ? day.reverse() : day).join('-')} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
}

/**
 * Records a voice note: it starts by itself once the microphone is allowed,
 * and shows how long it is and how loud it is heard, so that a person sees
 * it works; Stop ends it, or its longest does. Then it can be heard, put in
 * (Insert) or recorded again. One cut off, by a call or by leaving the app,
 * is there with what was said until then, and says so. What went wrong is
 * said, with Try again where that can help.
 *
 * Only its own buttons end it: a press beside the sheet, easily made with a
 * phone in the hand, would lose what was said. Its Close, and Escape, let go
 * of it. The microphone is on only while it records.
 */
export function VoiceSheet({ voice, touch, language, container, onInsert, onClose, translate: t }: VoiceSheetProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'asking' });
  const [seconds, setSeconds] = useState(0);
  const recording = useRef<VoiceRecording | null>(null);
  const meter = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const address = useRef<string | null>(null);
  // As the sheet opened: the host's object may be a new one on each render, and a new one would record anew.
  const [notes] = useState(voice);
  const [onPhone] = useState(touch);

  const forget = useCallback(() => {
    recording.current?.cancel();
    recording.current = null;
    if (address.current) {
      URL.revokeObjectURL(address.current);
      address.current = null;
    }
  }, []);
  const start = useCallback(() => {
    forget();
    setSeconds(0);
    setPhase({ kind: 'asking' });
    recording.current = recordVoice(
      notes,
      {
        started: () => setPhase({ kind: 'recording' }),
        done: (made, length, cut) => {
          address.current = URL.createObjectURL(made);
          setPhase({ kind: 'recorded', recording: made, seconds: length, cut, address: address.current });
        },
        failed: (why) => setPhase({ kind: 'failed', why }),
      },
      onPhone,
    );
  }, [forget, notes, onPhone]);

  useEffect(() => {
    start();

    return forget;
  }, [start, forget]);

  // How long and how loud, while it records. The meter is moved without React, many times a second.
  const recordingNow = phase.kind === 'recording';
  useEffect(() => {
    if (!recordingNow) {
      return undefined;
    }
    const since = performance.now();
    let frame = 0;
    const draw = () => {
      setSeconds(Math.floor((performance.now() - since) / 1000));
      meter.current?.style.setProperty('--zre-voice-level', String(recording.current?.level() ?? 0));
      frame = requestAnimationFrame(draw);
    };
    draw();

    return () => cancelAnimationFrame(frame);
  }, [recordingNow]);

  // Focus follows what there is to press: Stop, then Insert, or Retry; Close
  // until there is one, so that Escape and Tab are the sheet's from the start.
  useLayoutEffect(() => {
    const target = main.current ?? panel.current?.querySelector<HTMLElement>('.zre-sheet__close');
    target?.focus({ preventScroll: true });
  }, [phase.kind]);

  const insert = () => {
    if (phase.kind !== 'recorded') {
      return;
    }
    const { type } = phase.recording;
    const name = t('rich-editor.voice-file', 'Voice note {{ date }}', { date: dayAndTime(new Date(), language) });
    onInsert(new File([phase.recording], `${name}.${voiceExtension(type)}`, { type }));
  };

  const again = t('rich-editor.voice-again', 'Record again');
  const said =
    phase.kind === 'asking'
      ? t('rich-editor.voice-asking', 'Opening the microphone…')
      : phase.kind === 'recording'
        ? t('rich-editor.voice-recording', 'Recording')
        : phase.kind === 'recorded'
          ? t('rich-editor.voice-recorded', 'Recorded {{ time }}', { time: clock(phase.seconds) })
          : phase.why === 'denied'
            ? t(
                'rich-editor.voice-denied',
                "The microphone isn't allowed. Allow it in the browser's or the app's settings, then try again.",
              )
            : phase.why === 'missing'
              ? t('rich-editor.voice-missing', 'No microphone was found on this device.')
              : t(
                  'rich-editor.voice-failed',
                  "Couldn't record. Check in this device's settings that the app may use the microphone, or whether another app is using it.",
                );

  return (
    <SheetShell
      title={t('rich-editor.insert-voice', 'Voice note')}
      container={container}
      stays
      panelRef={panel}
      onClose={onClose}
      translate={t}>
      <div className="zre-voice">
        {/* Always there, so a screen reader hears each change. */}
        <p className="zre-voice__said" role="status">
          {said}
          {phase.kind === 'recorded' && phase.cut && (
            <>
              <br />
              {t(
                'rich-editor.voice-cut',
                'It stopped as you left the app, or the microphone was taken away. What you said is kept.',
              )}
            </>
          )}
        </p>
        {phase.kind === 'recording' && (
          <>
            {/* No live region: a clock read out each second would talk over the person. */}
            <p className="zre-voice__time">{clock(seconds)}</p>
            <div ref={meter} className="zre-voice__meter" aria-hidden="true" />
            <button
              ref={main}
              type="button"
              className="zre-voice__stop"
              aria-label={t('rich-editor.voice-stop', 'Stop')}
              onClick={() => recording.current?.stop()}>
              <Icon name="stop" />
            </button>
            <p className="zre-sheet__hint">
              {t('rich-editor.voice-limit', 'At most {{ time }}, then it stops by itself.', {
                time: clock(notes.maxSeconds ?? VOICE_MAX_SECONDS),
              })}
            </p>
          </>
        )}
        {phase.kind === 'recorded' && (
          <>
            <audio className="zre-voice__player" src={phase.address} controls />
            <div className="zre-link-sheet__actions">
              <button type="button" className="zre-voice__again" onClick={start}>
                {again}
              </button>
              <button ref={main} type="button" className="zre-link-sheet__apply" onClick={insert}>
                {t('rich-editor.insert', 'Insert')}
              </button>
            </div>
          </>
        )}
        {phase.kind === 'failed' && phase.why !== 'missing' && (
          <button ref={main} type="button" className="zre-link-sheet__apply" onClick={start}>
            {t('rich-editor.retry', 'Retry')}
          </button>
        )}
      </div>
    </SheetShell>
  );
}
