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
    vi.useRealTimers();
  });

  const open = (props: Partial<Parameters<typeof DateSheet>[0]> = {}) =>
    act(() =>
      root.render(
        createElement(DateSheet, { day: '', locale: 'en', container, onChoose, onClose, translate, ...props }),
      ),
    );
  const press = (target: Element | null | undefined) => act(() => (target as HTMLElement | null)?.click());
  /** A key where the focus is; whether the browser's own answer to it was held back. */
  const key = (name: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
    act(() => void document.activeElement?.dispatchEvent(event));

    return event.defaultPrevented;
  };
  const offered = () => [...container.querySelectorAll<HTMLButtonElement>('.zre-sheet__item')];
  const month = () => container.querySelector('.zre-calendar__month')?.textContent;
  const day = (iso: string) => container.querySelector<HTMLElement>(`.zre-calendar__day[data-day="${iso}"]`);
  const turn = (name: string) => container.querySelector<HTMLElement>(`.zre-calendar button[aria-label="${name}"]`);
  const focused = () => (document.activeElement as HTMLElement | null)?.dataset['day'];
  const tabStops = () =>
    [...container.querySelectorAll<HTMLElement>('.zre-calendar__day[tabindex="0"]')].map((each) => each.dataset['day']);

  it('offers today, tomorrow and next week, each written out in the editor’s language', () => {
    open({ locale: 'vi' });

    expect(offered().map((each) => [...each.children].map((part) => part.textContent))).toEqual([
      ['Hôm nay', 'Thứ 4, 23/12'],
      ['Ngày mai', 'Thứ 5, 24/12'],
      ['Next week', 'Thứ 2, 28/12'],
    ]);
    press(offered()[1]);

    expect(onChoose.mock.calls).toEqual([['2026-12-24']]);
  });

  it('starts on the first of them', () => {
    open({ day: '2026-12-31' });

    expect(document.activeElement).toBe(offered()[0]);
  });

  it('has nothing the browser would have to open: some web views open none, and say nothing', () => {
    open();

    expect(container.querySelectorAll('input, select')).toHaveLength(0);
  });

  it('closes with Close, Escape or a press outside, and chooses nothing', () => {
    open();
    press(container.querySelector('.zre-sheet__close'));
    key('Escape');
    press(container.querySelector('.zre-sheet__backdrop'));

    expect(onClose).toHaveBeenCalledTimes(3);
    expect(onChoose).not.toHaveBeenCalled();
  });

  describe('its calendar', () => {
    it('shows this month and marks today, for a new chip', () => {
      open();

      expect(month()).toBe('December 2026');
      expect([...container.querySelectorAll('[aria-current="date"]')]).toEqual([day('2026-12-23')]);
      expect(container.querySelector('[aria-selected]')).toBeNull();
    });

    it('shows the month of the chip’s day, and that day as the chosen one', () => {
      open({ day: '2030-03-15' });

      expect(month()).toBe('March 2030');
      expect([...container.querySelectorAll('[aria-selected="true"]')]).toEqual([day('2030-03-15')?.parentElement]);
      expect(container.querySelector('[aria-current]')).toBeNull();
    });

    it('chooses a day with one press', () => {
      open();
      press(day('2026-12-30'));

      expect(onChoose.mock.calls).toEqual([['2026-12-30']]);
    });

    it('goes a month back or on with its buttons, which keep the focus', () => {
      open({ day: '2027-01-31' });
      turn('Next month')?.focus();
      press(turn('Next month'));
      expect([month(), tabStops()]).toEqual(['February 2027', ['2027-02-28']]);
      expect(document.activeElement).toBe(turn('Next month'));

      press(turn('Previous month'));
      press(turn('Previous month'));
      expect(month()).toBe('December 2026');
      expect(onChoose).not.toHaveBeenCalled();
    });

    it('is a grid of dates to a screen reader, each day, column and month named in full', () => {
      open();
      const grid = container.querySelector('[role="grid"]');
      const columns = [...container.querySelectorAll('th')].map((each) => [each.textContent, each.abbr]);

      expect(container.querySelector('.zre-calendar')?.getAttribute('aria-label')).toBe('Another day');
      expect(container.querySelector(`[id="${grid?.getAttribute('aria-labelledby')}"]`)?.textContent).toBe(month());
      expect([columns[0], columns[6]]).toEqual([
        ['Mon', 'Monday'],
        ['Sun', 'Sunday'],
      ]);
      expect(day('2026-12-25')?.textContent).toBe('25');
      expect(day('2026-12-25')?.getAttribute('aria-label')).toBe('Friday, 25 December 2026');
    });

    it('speaks Vietnamese in a Vietnamese editor', () => {
      open({ locale: 'vi-VN' });

      expect(month()).toBe('Tháng 12 năm 2026');
      expect([...container.querySelectorAll('th')].map((each) => each.textContent)).toEqual([
        'T2',
        'T3',
        'T4',
        'T5',
        'T6',
        'T7',
        'CN',
      ]);
      expect(day('2026-12-25')?.getAttribute('aria-label')).toMatch(/^Thứ Sáu, .*25 tháng 12, 2026$/u);
    });

    it('names each day right for a reader west of Greenwich too', () => {
      vi.stubEnv('TZ', 'America/Los_Angeles');
      try {
        expect(new Date('2026-12-25T00:00:00Z').getDate()).toBe(24);
        open({ day: '2026-12-01' });

        expect(month()).toBe('December 2026');
        expect(day('2026-12-01')?.getAttribute('aria-label')).toBe('Tuesday, 1 December 2026');
        expect(container.querySelector('th')?.textContent).toBe('Mon');
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it.each([
      ['ArrowRight', false, '2026-12-24'],
      ['ArrowLeft', false, '2026-12-22'],
      ['ArrowDown', false, '2026-12-30'],
      ['ArrowUp', false, '2026-12-16'],
      ['Home', false, '2026-12-21'],
      ['End', false, '2026-12-27'],
      ['PageDown', false, '2027-01-23'],
      ['PageUp', false, '2026-11-23'],
      ['PageDown', true, '2027-12-23'],
      ['PageUp', true, '2025-12-23'],
    ])('goes with %s (Shift: %s) to %s, and the sheet does not scroll', (name, shiftKey, reached) => {
      open();
      day('2026-12-23')?.focus();

      expect(key(name, { shiftKey })).toBe(true);
      expect(focused()).toBe(reached);
      expect(tabStops()).toEqual([reached]);
    });

    it('goes on into the next month with the arrows, and Enter there chooses', () => {
      open();
      day('2026-12-23')?.focus();
      key('ArrowDown');
      key('ArrowDown');
      expect([month(), focused()]).toEqual(['January 2027', '2027-01-06']);

      press(document.activeElement);
      expect(onChoose.mock.calls).toEqual([['2027-01-06']]);
    });

    it('leaves the browser its own keys: with Alt, Ctrl or ⌘, and any other', () => {
      open();
      day('2026-12-23')?.focus();

      expect(key('ArrowLeft', { altKey: true })).toBe(false);
      expect(key('ArrowLeft', { metaKey: true })).toBe(false);
      expect(key('Home', { ctrlKey: true })).toBe(false);
      expect(key('Enter')).toBe(false);
      expect(focused()).toBe('2026-12-23');
    });

    it('is one stop for Tab, the last in the sheet: from it Tab goes round to Close', () => {
      open();
      day('2026-12-23')?.focus();
      key('ArrowRight');
      expect(tabStops()).toEqual(['2026-12-24']);

      key('Tab');
      expect(document.activeElement).toBe(container.querySelector('.zre-sheet__close'));
    });
  });
});
