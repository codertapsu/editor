import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { DateSheet } from './date-sheet.js';

// act() flushes React's renders and effects in place.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const translate = (_key: string, english: string) => english;

describe('DateSheet', () => {
  let host: HTMLElement;
  let container: HTMLElement;
  let root: Root;
  const onChoose = vi.fn<(iso: string) => void>();
  const onClose = vi.fn<() => void>();

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 19), toFake: ['Date'] });
    // As an iPhone's for a date: it does nothing, and throws nothing. Nothing here may need it.
    Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: vi.fn() });
    host = document.body.appendChild(document.createElement('div'));
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    onChoose.mockReset();
    onClose.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    container.remove();
    expect((HTMLInputElement.prototype as { showPicker?: unknown }).showPicker).not.toHaveBeenCalled();
    Reflect.deleteProperty(HTMLInputElement.prototype, 'showPicker');
    vi.useRealTimers();
  });

  const open = (props: Partial<Parameters<typeof DateSheet>[0]> = {}) =>
    act(() =>
      root.render(
        createElement(DateSheet, {
          day: '',
          action: 'Insert',
          locale: 'en',
          container,
          onChoose,
          onClose,
          translate,
          ...props,
        }),
      ),
    );
  const days = () => [...container.querySelectorAll<HTMLButtonElement>('.zre-sheet__item')];
  const field = () => container.querySelector('input') as HTMLInputElement;
  const action = () => container.querySelector('button[type="submit"]') as HTMLButtonElement;
  const press = (target: Element | null | undefined) => {
    target?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    // What a press does before its click: the focus leaves what was pressed beside.
    if (target?.matches('.zre-sheet__backdrop')) {
      (document.activeElement as HTMLElement | null)?.blur();
    }
    act(() => (target as HTMLElement | null)?.click());
  };
  /**
   * As the browser's calendar does with a day: into the field, and told as a change. Set past the element's own
   * `value`, which React watches: set there, React takes it for its own doing and hears no change.
   */
  const report = (day: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field(), day);
    field().dispatchEvent(new Event('input', { bubbles: true }));
    field().dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('offers today, tomorrow and next week, each written out in the editor’s language', () => {
    open({ locale: 'vi' });

    expect(days().map((day) => [...day.children].map((part) => part.textContent))).toEqual([
      ['Hôm nay', 'Thứ 4, 23/12/2026'],
      ['Ngày mai', 'Thứ 5, 24/12/2026'],
      ['Next week', 'Thứ 2, 28/12/2026'],
    ]);
    press(days()[1]);

    expect(onChoose.mock.calls).toEqual([['2026-12-24']]);
  });

  it('starts on the first of them, and never in the field, whose calendar an iPhone opens with the focus', () => {
    open({ day: '2026-12-31' });

    expect(document.activeElement).toBe(days()[0]);
  });

  it('has a field for any other day, named, on today or on the chip’s day: never empty', () => {
    open();
    expect([field().type, field().value]).toEqual(['date', '2026-12-23']);
    expect(container.querySelector('label')?.htmlFor).toBe(field().id);
    expect(container.querySelector('label')?.textContent).toBe('Another day');

    act(() => root.render(null));
    open({ day: '2030-03-15', action: 'Change' });
    expect([field().value, action().textContent]).toEqual(['2030-03-15', 'Change']);
  });

  it('puts the field’s day in with the button or Enter alone, however often it reports one', () => {
    open();
    field().focus();
    // As an iPhone does when its calendar opens on an empty field, then with each day touched.
    report('2026-12-23');
    report('2026-12-29');
    report('2026-12-30');
    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    press(action());
    expect(onChoose.mock.calls).toEqual([['2026-12-30']]);

    // Enter in the field sends its form. A day no event told of counts too.
    field().value = '2027-01-02';
    act(() => field().form?.requestSubmit());
    expect(onChoose).toHaveBeenLastCalledWith('2027-01-02');
  });

  it('puts nothing in from an emptied field, and takes the focus there', () => {
    open();
    report('');
    press(action());

    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field());
  });

  it('keeps the sheet, and the day picked, at the press outside that closes a phone’s calendar', () => {
    open();
    const backdrop = container.querySelector('.zre-sheet__backdrop');
    field().focus();
    report('2026-12-30');
    press(backdrop);
    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe('2026-12-30');

    // The next one is a press outside like any other.
    press(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('closes at once with Close and with Escape, the field in use too', () => {
    open();
    field().focus();
    press(container.querySelector('.zre-sheet__close'));
    expect(onClose).toHaveBeenCalledTimes(1);

    field().focus();
    act(() => {
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onChoose).not.toHaveBeenCalled();
  });
});
