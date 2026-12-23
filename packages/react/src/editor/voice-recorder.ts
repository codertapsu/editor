import type { VoiceNotes } from '../models/voice-notes.model.js';

import { bareType } from './file-types.js';

/** Why there is no recording: the microphone was not allowed, there is none, or it could not be used. */
export type VoiceFailure = 'denied' | 'missing' | 'failed';

/** The longest a recording may be where the host does not say, in seconds. */
export const VOICE_MAX_SECONDS = 300;

// What a recording is asked to be, best first: AAC in an MP4, which every
// phone and browser plays, whatever recorded it; then what browsers that
// cannot write one do, Opus in a WebM or an Ogg.
const TYPES = [
  ...['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'],
  ...['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg'],
];
// The extension each goes in under. A WebM's is the one of sound alone, by
// which the read view knows it for one (isAudioFile): ".webm" is a video's.
const EXTENSIONS: Readonly<Record<string, string>> = {
  'audio/mp4': 'm4a',
  'audio/webm': 'weba',
  'audio/ogg': 'ogg',
};
// Speech, clear, at half a megabyte a minute.
const BITS_PER_SECOND = 64_000;
// How loud a voice near the phone is, as the root mean square of its
// samples: what the meter shows as full.
const LOUD = 0.25;

/** The extension a recording's file has, by its type. */
export const voiceExtension = (type: string): string => EXTENSIONS[bareType(type)] ?? 'weba';

/** What a recording tells: it began, it ended with this, or there is none. One of the last two, once. */
interface VoiceEvents {
  started: () => void;
  /** `cut`: neither the person nor its longest ended it, but the app was left, or the microphone taken away. */
  done: (recording: Blob, seconds: number, cut: boolean) => void;
  failed: (why: VoiceFailure) => void;
}

/** A recording under way. */
export interface VoiceRecording {
  /** Ends it: `done` is told what was recorded. Nothing before it began. */
  stop: () => void;
  /** Ends it with nothing: no event is told any more. */
  cancel: () => void;
  /** How loud it is now, from 0 to 1; 0 where that cannot be measured. */
  level: () => number;
}

/** Why the browser did not open the microphone, by its error's name. */
function reasonOf(error: unknown): VoiceFailure {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'denied';
  }

  return name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'failed';
}

/** What measures how loud a stream is; null where the browser cannot. Closed with the recording. */
function meterOf(stream: MediaStream): { level: () => number; close: () => void } | null {
  try {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    void context.resume().catch(() => undefined);
    const samples = new Float32Array(analyser.fftSize);

    return {
      level: () => {
        analyser.getFloatTimeDomainData(samples);
        const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;

        return Math.min(1, Math.sqrt(power) / LOUD);
      },
      close: () => void context.close().catch(() => undefined),
    };
  } catch {
    return null;
  }
}

/**
 * Keeps the screen on, where the browser can, until what it gives back is
 * called: nobody touches a phone while speaking, and one that locks itself
 * takes the microphone away.
 */
function keepScreenOn(): () => void {
  // Missing, in an older browser, or refused, with the battery low say: the screen goes off as it would.
  const lock = (async () => navigator.wakeLock.request('screen'))().catch(() => null);

  return () => void lock.then((held) => held?.release()).catch(() => undefined);
}

/**
 * Records from the microphone: the host's own permission first
 * (VoiceNotes.allow), then the browser's, then until `stop`, the host's
 * longest, or an interruption, which keeps what was recorded so far. The
 * microphone is let go of in every case, so the phone's sign that it is on
 * goes with the recording; the screen stays on until then.
 *
 * What interrupts it: the microphone taken away, by a call say, which an
 * iPhone tells by muting it, never by ending it; and `onPhone`, the app left
 * or the phone locked, after which Android gives silence and tells nothing.
 * On a computer a page out of sight goes on recording.
 */
export function recordVoice({ allow, maxSeconds }: VoiceNotes, events: VoiceEvents, onPhone: boolean): VoiceRecording {
  let over = false;
  let release: () => void = () => undefined;
  let end: () => void = () => undefined;
  let level: () => number = () => 0;

  const finish = (tell: () => void) => {
    if (!over) {
      over = true;
      release();
      tell();
    }
  };
  const run = async () => {
    if (allow && !(await allow().catch(() => false))) {
      finish(() => events.failed('denied'));
    }
    if (over) {
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const tracks = stream.getTracks();
    release = () => tracks.forEach((track) => track.stop());
    // Called off while the browser asked.
    if (over) {
      release();

      return;
    }
    const type = TYPES.find((each) => MediaRecorder.isTypeSupported(each));
    const recorder = new MediaRecorder(stream, {
      ...(type ? { mimeType: type } : {}),
      audioBitsPerSecond: BITS_PER_SECOND,
    });
    const meter = meterOf(stream);
    const parts: Blob[] = [];
    let startedAt = performance.now();
    let endedAt = 0;
    let cut = false;
    let limit = 0;
    let letScreenOff: () => void = () => undefined;
    end = () => {
      // Now, not as the recorder says it stopped: with the app left, it may say so only once the person is back.
      endedAt ||= performance.now();
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    };
    const interrupt = () => {
      if (!endedAt) {
        cut = true;
        end();
      }
    };
    const leave = () => {
      if (document.visibilityState === 'hidden') {
        interrupt();
      }
    };
    release = () => {
      window.clearTimeout(limit);
      document.removeEventListener('visibilitychange', leave);
      letScreenOff();
      meter?.close();
      tracks.forEach((track) => track.stop());
    };
    level = () => meter?.level() ?? 0;
    recorder.addEventListener('start', () => {
      if (!over) {
        startedAt = performance.now();
        limit = window.setTimeout(end, (maxSeconds ?? VOICE_MAX_SECONDS) * 1000);
        letScreenOff = keepScreenOn();
        // From here on only: a phone's question whether the app may use the microphone may hide the page too.
        if (onPhone) {
          document.addEventListener('visibilitychange', leave);
        }
        events.started();
      }
    });
    recorder.addEventListener('dataavailable', ({ data }) => {
      if (data.size > 0) {
        parts.push(data);
      }
    });
    recorder.addEventListener('error', () => finish(() => events.failed('failed')));
    recorder.addEventListener('stop', () => {
      const seconds = ((endedAt || performance.now()) - startedAt) / 1000;
      const recording = new Blob(parts, { type: bareType(recorder.mimeType || type || parts[0]?.type || '') });
      finish(() => (recording.size > 0 ? events.done(recording, seconds, cut) : events.failed('failed')));
    });
    for (const track of tracks) {
      track.addEventListener('ended', interrupt);
      track.addEventListener('mute', interrupt);
    }
    recorder.start();
  };
  run().catch((error: unknown) => finish(() => events.failed(reasonOf(error))));

  return {
    stop: () => end(),
    cancel: () => {
      const stop = end;
      finish(() => undefined);
      stop();
    },
    level: () => (over ? 0 : level()),
  };
}
