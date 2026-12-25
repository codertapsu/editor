import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { SheetShell } from './sheet-shell.js';

// act() flushes React's renders and effects in place.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const translate = (_key: string, english: string) => english;

describe('SheetShell', () => {
  let host: HTMLElement;
  let container: HTMLElement;
  let root: Root;

  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    container.remove();
  });

  const render = (props: Partial<Omit<Parameters<typeof SheetShell>[0], 'children'>> = {}) =>
    act(() =>
      root.render(
        createElement(SheetShell, {
          title: 'Find',
          container,
          onClose: () => undefined,
          translate,
          ...props,
          children: [
            createElement('button', { key: 'first', type: 'button', className: 'first' }, 'First'),
            createElement('button', { key: 'last', type: 'button', className: 'last' }, 'Last'),
          ],
        }),
      ),
    );
  const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
  const press = (target: Element, key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  it('is a modal dialog in the container, named and headed by its title', () => {
    render();

    expect(host.childElementCount).toBe(0);
    expect(dialog()?.getAttribute('aria-modal')).toBe('true');
    expect(dialog()?.getAttribute('aria-label')).toBe('Find');
    expect(dialog()?.querySelector('.zre-sheet__title')?.textContent).toBe('Find');
    expect(dialog()?.querySelector('.zre-sheet__close')?.textContent).toBe('Close');
    expect(dialog()?.querySelector('.zre-sheet__panel .first')).not.toBeNull();
    expect(dialog()?.querySelector('.zre-sheet__back')).toBeNull();
  });

  it('closes on Close, on a tap outside, and on Escape', () => {
    const onClose = vi.fn();
    render({ onClose });

    act(() => dialog()?.querySelector<HTMLElement>('.zre-sheet__close')?.click());
    act(() => dialog()?.querySelector<HTMLElement>('.zre-sheet__backdrop')?.click());
    const escape = press(dialog()!.querySelector('.first')!, 'Escape');

    expect(onClose).toHaveBeenCalledTimes(3);
    expect(escape.defaultPrevented).toBe(true);
  });

  it("keeps the Escape keyup from the page, once, so the page's overlay stays open", () => {
    const heard = vi.fn();
    document.addEventListener('keyup', heard);
    render();

    press(dialog()!.querySelector('.first')!, 'Escape');
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
    document.removeEventListener('keyup', heard);

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside: on from the last control to the first, back from the first to the last', () => {
    render();
    const close = dialog()!.querySelector<HTMLElement>('.zre-sheet__close')!;
    const last = dialog()!.querySelector<HTMLElement>('.last')!;

    last.focus();
    const forward = press(last, 'Tab');
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(close);

    const back = press(close, 'Tab', { shiftKey: true });
    expect(back.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it('rides the keyboard only when asked to', () => {
    render();
    expect(dialog()?.className).toBe('zre-sheet');

    render({ keyboard: true });
    expect(dialog()?.className).toBe('zre-sheet zre-sheet--keyboard');
  });

  it('is asked to by each sheet that holds a field', () => {
    const files = [__dirname, join(__dirname, '../desktop')].flatMap((folder) =>
      readdirSync(folder)
        .filter((name) => name.endsWith('.tsx'))
        .map((name) => ({ name, source: readFileSync(join(folder, name), 'utf8') })),
    );
    const sheets = files.flatMap(({ name, source }) => {
      const frame = /<SheetShell\s(.*?)translate=\{t\}>/s.exec(source)?.[1];
      const field = /<(input|textarea|RichEditor|CommentsList|TemplateNameForm)\s/.test(source);

      return frame && field ? [{ name, keyboard: /\bkeyboard\s/.test(frame) }] : [];
    });

    expect(sheets.filter(({ keyboard }) => !keyboard)).toEqual([]);
    expect(sheets.map(({ name }) => name)).toEqual(expect.arrayContaining(['comments-sheet.tsx', 'history-sheet.tsx']));
  });

  it('takes more room only when asked to: a large dialog, or the whole screen', () => {
    render({ size: 'large' });
    expect(dialog()?.className).toBe('zre-sheet zre-sheet--large');

    render({ size: 'full' });
    expect(dialog()?.className).toBe('zre-sheet zre-sheet--full');
  });

  it('leaves nothing selected under a whole screen, where a phone would draw it over the sheet', () => {
    const text = host.parentElement!.appendChild(document.createElement('p'));
    text.textContent = 'Words of the text';
    const select = (of: Node) => document.getSelection()?.selectAllChildren(of);
    const selected = () => String(document.getSelection());

    // Under any other sheet they show, and stay.
    select(text);
    render({ size: 'large' });
    expect(selected()).toBe('Words of the text');

    render({ size: 'full' });
    expect(selected()).toBe('');

    // Its own are its own.
    act(() => root.render(null));
    act(() =>
      root.render(
        createElement(SheetShell, {
          title: 'Find',
          container,
          size: 'full',
          onClose: () => undefined,
          translate,
          children: createElement(
            'p',
            { ref: (own: HTMLElement | null) => void (own && select(own)) },
            'Words of the sheet',
          ),
        }),
      ),
    );
    expect(selected()).toBe('Words of the sheet');
    text.remove();
  });

  it('puts the page back where it was as a whole screen closes, whatever scrolled it meanwhile', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const at = (top: number) => Object.defineProperty(window, 'scrollY', { configurable: true, value: top });
    const onClose = vi.fn(() => expect(scrollTo).toHaveBeenCalledTimes(1));
    at(700);
    render({ size: 'full', onClose });
    // The keyboard is up, and the sheet drawn again.
    at(1658);
    render({ size: 'full', onClose });
    act(() => dialog()?.querySelector<HTMLElement>('.zre-sheet__close')?.click());

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 700, behavior: 'instant' });

    // Beside any other sheet the page shows, and stays as it is; so does one that did not move.
    scrollTo.mockClear();
    at(1658);
    render({ size: 'large' });
    press(dialog()!.querySelector('.first')!, 'Escape');
    at(700);
    render({ size: 'full' });
    press(dialog()!.querySelector('.first')!, 'Escape');
    expect(scrollTo).not.toHaveBeenCalled();
    at(0);
    scrollTo.mockRestore();
  });

  it("puts the sheet's own controls in its header, between the title and Close, inside the Tab loop", () => {
    render({ actions: createElement('button', { type: 'button', className: 'save' }, 'Save this version') });
    const header = [...(dialog()?.querySelector('.zre-sheet__header')?.children ?? [])];

    expect(header.map((child) => child.className)).toEqual(['zre-sheet__title', 'save', 'zre-sheet__close']);

    const save = dialog()!.querySelector<HTMLElement>('.save')!;
    const last = dialog()!.querySelector<HTMLElement>('.last')!;
    last.focus();
    press(last, 'Tab');
    expect(document.activeElement).toBe(save);
  });

  it('offers Back, before the title, from a view the sheet opened', () => {
    const onBack = vi.fn();
    render({ onBack });
    const back = dialog()?.querySelector<HTMLElement>('.zre-sheet__header > :first-child');

    expect(back?.className).toBe('zre-sheet__back');
    expect(back?.getAttribute('aria-label')).toBe('Back');
    act(() => back?.click());
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
