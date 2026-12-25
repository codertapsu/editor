import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { type Follow, useFollower } from './use-follower.js';

// act() flushes React's renders and effects in place.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useFollower', () => {
  /** What was begun and ended, in order; and the ref as React last had it. */
  const seen: string[] = [];
  let ref: ReturnType<typeof useFollower>;
  const following =
    (name: string): Follow =>
    (element) => {
      seen.push(`${name} begins on ${element.id}`);
      return () => seen.push(`${name} ends`);
    };
  const one = following('one');
  const Bar = ({ follow }: { follow: Follow | null }) => {
    ref = useFollower(follow);
    return createElement('div', { ref, id: 'bar' });
  };
  beforeEach(() => seen.splice(0));

  it('has it at work while the element is there, and one at a time', () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    const draw = (follow: Follow | null) => act(() => root.render(createElement(Bar, { follow })));
    draw(one);
    draw(one);
    expect(seen).toEqual(['one begins on bar']);

    draw(following('two'));
    expect(seen).toEqual(['one begins on bar', 'one ends', 'two begins on bar']);

    draw(null);
    expect(seen.at(-1)).toBe('two ends');

    draw(one);
    act(() => root.unmount());
    expect(seen.slice(4)).toEqual(['one begins on bar', 'one ends']);
  });

  it('returns nothing, which React 18 warns of, and ends as either React says that the element is gone: with null', () => {
    const root = createRoot(document.createElement('div'));
    act(() => root.render(createElement(Bar, { follow: one })));
    seen.splice(0);
    const other = Object.assign(document.createElement('div'), { id: 'other' });

    expect(ref(other)).toBeUndefined();
    expect(ref(null)).toBeUndefined();
    expect(seen).toEqual(['one ends', 'one begins on other', 'one ends']);
    act(() => root.unmount());
  });
});
