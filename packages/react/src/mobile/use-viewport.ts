import { useEffect, useState } from 'react';

import { type KeyboardState, keyboardState, onKeyboardChange } from './keyboard.js';

export interface ViewportMetrics {
  innerHeight: number;
  /** visualViewport height: what is left above the on-screen keyboard */
  height: number;
  offsetTop: number;
  /** CSS px the keyboard covers at the bottom of the layout viewport */
  inset: number;
  keyboardOpen: boolean;
  coarsePointer: boolean;
}

const coarsePointer = () => window.matchMedia('(pointer: coarse)').matches;

const toMetrics = (state: KeyboardState): ViewportMetrics => ({
  innerHeight: state.innerHeight,
  height: state.height,
  offsetTop: state.offsetTop,
  inset: state.inset,
  keyboardOpen: state.open,
  coarsePointer: coarsePointer(),
});

/**
 * The keyboard for what React lays out: page padding, scroll margins, the debug
 * panel. The bars that sit on the keyboard follow it directly (followKeyboard),
 * so this can settle: an open/close lands at once, other changes after a pause.
 * Re-rendering the page on every frame of a scroll costs low-end Android dearly.
 */
export function useViewportMetrics(): ViewportMetrics {
  const [metrics, setMetrics] = useState(() => toMetrics(keyboardState()));

  useEffect(() => {
    let timer = 0;
    let open = keyboardState().open;
    const unsubscribe = onKeyboardChange((state) => {
      window.clearTimeout(timer);
      if (state.open !== open) {
        open = state.open;
        setMetrics(toMetrics(state));
        return;
      }
      timer = window.setTimeout(() => setMetrics(toMetrics(state)), 150);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  return metrics;
}
