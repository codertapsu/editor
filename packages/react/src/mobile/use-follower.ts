import { type RefCallback, useCallback, useRef } from 'react';

/** Works on an element from now on, until what it returns is called. */
export type Follow = (element: HTMLElement) => () => void;

/**
 * A ref that has `follow` at work for as long as its element is in the page
 * (followKeyboard, say); with none, nothing is.
 *
 * React 19 calls what a ref returns as its element goes. React 18 only warns
 * of it in the console, and what began never ends. Both call a ref that
 * returns nothing with null then, so this one returns nothing.
 */
export function useFollower(follow: Follow | null): RefCallback<HTMLElement> {
  const stop = useRef<(() => void) | null>(null);

  return useCallback(
    (element: HTMLElement | null) => {
      stop.current?.();
      stop.current = element && follow ? follow(element) : null;
    },
    [follow],
  );
}
