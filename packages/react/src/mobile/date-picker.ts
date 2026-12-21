interface DatePickerRequest {
  /** The day it opens on, `YYYY-MM-DD`: the chip's, or '' for today. */
  value: string;
  /** Where it belongs on screen, the caret's place: a desktop's calendar opens under it. */
  near: DOMRect | null;
  /** The field's name, which a screen reader says while the picker is open. */
  label: string;
  /** Once: the day picked, or null for none (the picker closed, or another opened). */
  onDone: (iso: string | null) => void;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/u;

/** What the page sees of someone moving on: a press, a key or a focus anywhere. */
const PAGE_EVENTS = ['pointerdown', 'keydown', 'focusin'] as const;

/**
 * The browser's own date picker, for one choice: a date field made for it,
 * unseen at the caret, opened with showPicker() where the browser has it,
 * else by focusing and clicking the field, as a tap on it would. Called inside
 * the tap that asks for it: browsers open a picker only then.
 *
 * The field is drawn, never `display: none` (showPicker refuses a field that
 * is not), and leaves the page with the first day picked, on losing focus
 * (a phone's picker closing), on Escape, or when the returned function
 * closes it. A desktop's calendar closed without a day tells the page
 * nothing: its picker ends at the next press, key or focus on the page, or
 * the window's focus, a day picked just before that still winning.
 */
export function openDatePicker(container: HTMLElement, request: DatePickerRequest): () => void {
  const field = document.createElement('input');
  field.type = 'date';
  field.className = 'zre-date-picker';
  field.tabIndex = -1;
  field.value = request.value;
  field.setAttribute('aria-label', request.label);
  if (request.near) {
    field.style.left = `${Math.round(request.near.left)}px`;
    field.style.top = `${Math.round(request.near.bottom)}px`;
  }
  let open = true;
  const finish = (iso: string | null) => {
    if (!open) {
      return;
    }
    open = false;
    PAGE_EVENTS.forEach((name) => document.removeEventListener(name, elsewhere, true));
    window.removeEventListener('focus', elsewhere);
    field.removeEventListener('change', picked);
    field.removeEventListener('blur', blurred);
    field.removeEventListener('cancel', cancelled);
    field.removeEventListener('keydown', escape);
    field.remove();
    request.onDone(iso);
  };
  const picked = () => {
    if (DAY.test(field.value)) {
      finish(field.value);
    }
  };
  // A phone's picker closing takes the focus away, its day reported just before.
  const blurred = () => setTimeout(() => finish(null), 0);
  // The page used again, the calendar gone without a day: as the field's blur.
  const elsewhere = (event: Event) => {
    if (event.target !== field) {
      blurred();
    }
  };
  const cancelled = () => finish(null);
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      finish(null);
    }
  };
  field.addEventListener('change', picked);
  field.addEventListener('blur', blurred);
  field.addEventListener('cancel', cancelled);
  field.addEventListener('keydown', escape);
  container.append(field);
  try {
    field.showPicker();
    PAGE_EVENTS.forEach((name) => document.addEventListener(name, elsewhere, true));
    window.addEventListener('focus', elsewhere);
  } catch {
    // No showPicker, or one that refuses here (a frame of another origin): as a tap on the field would.
    field.focus({ preventScroll: true });
    field.click();
  }

  return () => finish(null);
}
