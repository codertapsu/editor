import { focusFree } from './focus-free.js';

describe('whether focus may go back after a wait', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('lets it while nothing has focus, or the target already has it, and not while something else does', () => {
    const target = document.body.appendChild(document.createElement('div'));
    const inside = target.appendChild(document.createElement('button'));
    const title = document.body.appendChild(document.createElement('input'));

    // Nothing focused: the page's body has it.
    expect(document.activeElement).toBe(document.body);
    expect(focusFree(target)).toBe(true);

    // Focus already in the target: taking it again leaves it as it is.
    inside.focus();
    expect(focusFree(target)).toBe(true);

    // The page's title, say: someone went on to it meanwhile, and keeps it.
    title.focus();
    expect(focusFree(target)).toBe(false);
  });

  it('lets it where a browser says nothing has focus with no active element at all', () => {
    const page = document.implementation.createHTMLDocument('');
    const target = page.body.appendChild(page.createElement('div'));
    Object.defineProperty(page, 'activeElement', { value: null });

    expect(focusFree(target)).toBe(true);
  });
});
