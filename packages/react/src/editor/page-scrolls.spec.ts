import { pageScrolls } from './page-scrolls.js';

describe('pageScrolls', () => {
  /** An editor in a box of the app's, with more in the box than it shows, or not. */
  const inBox = (overflow: string, more = true) => {
    const box = document.body.appendChild(document.createElement('div'));
    box.style.overflowY = overflow;
    Object.defineProperties(box, { scrollHeight: { value: more ? 900 : 400 }, clientHeight: { value: 400 } });

    return box.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
  };

  afterEach(() => document.body.replaceChildren());

  it('is the page that scrolls, with no box around that does', () => {
    expect(pageScrolls(document.body.appendChild(document.createElement('div')))).toBe(true);
    expect(pageScrolls(inBox('visible'))).toBe(true);
    expect(pageScrolls(inBox('hidden'))).toBe(true);
    // One that could, and has nothing to scroll.
    expect(pageScrolls(inBox('auto', false))).toBe(true);
  });

  it.each(['auto', 'scroll'])('is a box of the app’s that scrolls (%s), or the text itself', (overflow) => {
    const editor = inBox(overflow);

    expect(pageScrolls(editor)).toBe(false);
    expect(pageScrolls(editor.parentElement?.parentElement as HTMLElement)).toBe(false);
  });
});
