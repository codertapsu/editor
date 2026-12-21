import { openDatePicker } from './date-picker.js';

describe('the date picker', () => {
  afterEach(() => {
    document.body.replaceChildren();
    Reflect.deleteProperty(HTMLInputElement.prototype, 'showPicker');
  });

  const field = () => document.querySelector<HTMLInputElement>('.zre-date-picker');
  const open = (onDone: (iso: string | null) => void, value = '') =>
    openDatePicker(document.body, { value, near: null, label: 'Date', onDone });
  const pick = (value: string) => {
    const input = field();
    if (input) {
      input.value = value;
      input.dispatchEvent(new Event('change'));
    }
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('opens a date field under the caret with showPicker, and tells the first day picked, once', () => {
    const showPicker = vi.fn();
    Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: showPicker });
    const onDone = vi.fn();
    openDatePicker(document.body, { value: '2026-12-22', near: new DOMRect(40.4, 100, 0, 20), label: 'Date', onDone });

    expect(showPicker).toHaveBeenCalledTimes(1);
    expect(field()?.type).toBe('date');
    expect(field()?.value).toBe('2026-12-22');
    expect(field()?.getAttribute('aria-label')).toBe('Date');
    expect([field()?.style.left, field()?.style.top]).toEqual(['40px', '120px']);
    // Cleared, there is no day yet.
    pick('');
    expect(onDone).not.toHaveBeenCalled();

    pick('2026-12-25');
    expect(onDone).toHaveBeenCalledWith('2026-12-25');
    expect(field()).toBeNull();
    pick('2026-12-26');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('focuses and clicks the field where the browser has no showPicker', () => {
    const clicked = vi.fn();
    document.addEventListener('click', clicked);
    open(() => undefined);
    document.removeEventListener('click', clicked);

    expect(document.activeElement).toBe(field());
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('tells no day once the picker closes without one: Escape, cancel, or from outside', () => {
    const escaped = vi.fn();
    open(escaped);
    field()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(escaped).toHaveBeenCalledWith(null);
    expect(field()).toBeNull();

    const cancelled = vi.fn();
    open(cancelled);
    field()?.dispatchEvent(new Event('cancel'));
    expect(cancelled).toHaveBeenCalledWith(null);

    const closed = vi.fn();
    const close = open(closed);
    close();
    close();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledWith(null);
    expect(field()).toBeNull();
  });

  it("ends at the page's next press, key or focus once a desktop's calendar closes without a day", async () => {
    Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: vi.fn() });
    for (const [target, event] of [
      [document.body, new Event('pointerdown', { bubbles: true })],
      [document.body, new KeyboardEvent('keydown', { key: 'a', bubbles: true })],
      [document.body, new FocusEvent('focusin', { bubbles: true })],
      [window, new FocusEvent('focus')],
    ] as const) {
      const dismissed = vi.fn();
      open(dismissed);
      // Its own keys are the field's.
      field()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      await tick();
      expect(dismissed).not.toHaveBeenCalled();

      target.dispatchEvent(event);
      await tick();
      expect(dismissed).toHaveBeenCalledWith(null);
      expect(field()).toBeNull();
    }

    // A day picked just before the press wins; once over, nothing listens.
    const picked = vi.fn();
    open(picked);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    pick('2026-12-24');
    await tick();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await tick();
    expect(picked.mock.calls).toEqual([['2026-12-24']]);
  });

  it("tells no day once the field loses focus (a phone's picker closing), but a day reported just before wins", async () => {
    const dismissed = vi.fn();
    open(dismissed);
    field()?.blur();
    expect(dismissed).not.toHaveBeenCalled();
    await tick();
    expect(dismissed).toHaveBeenCalledWith(null);

    const picked = vi.fn();
    open(picked);
    field()?.blur();
    pick('2026-12-24');
    await tick();
    expect(picked).toHaveBeenCalledTimes(1);
    expect(picked).toHaveBeenCalledWith('2026-12-24');
  });
});
