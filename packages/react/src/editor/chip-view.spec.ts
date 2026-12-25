import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import type { Mock } from 'vitest';

import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';

import { type ChipViewOptions, withChipView } from './chip-view.js';
import { languageChanged } from './language.js';
import { awaitReference } from './reference-states.js';

// Monday 21 December 2026, mid-morning, in the runtime's own zone.
const MONDAY = new Date(2026, 11, 21, 10, 30);
const TUESDAY = new Date(2026, 11, 22, 9, 0);

const chip = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});
const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const todo = (checked: boolean, ...content: JSONContent[]): JSONContent => ({
  type: 'taskList',
  content: [{ type: 'taskItem', attrs: { checked }, content }],
});

/** Lets a resolve call go out, and its answer come back. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Waits for a provider's first resolve call: its code loads with the first chip that needs it. */
const asking = (asked: readonly unknown[]) => vi.waitFor(() => expect(asked).not.toHaveLength(0));

const WORDS = { noAccess: 'No access', done: 'done', closed: 'closed', overdue: 'Overdue' };
const VIETNAMESE = { noAccess: 'Không có quyền truy cập', done: 'hoàn thành', closed: 'đã đóng', overdue: 'Quá hạn' };

interface Asked {
  ids: readonly string[];
  signal: AbortSignal;
  answer: (states: Record<string, ReferenceState>) => void;
  fail: () => void;
}

/** A provider whose resolve answers when a test says so. */
function fakeProvider() {
  const asked: Asked[] = [];
  const resolve = vi.fn(
    (ids: readonly string[], { signal }: { signal: AbortSignal }) =>
      new Promise<Record<string, ReferenceState>>((answer, reject) => {
        asked.push({ ids: [...ids], signal, answer, fail: () => reject(new Error('Offline')) });
      }),
  );
  const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve };

  return { provider, asked, resolve };
}

/**
 * From here on, each focus and visibilitychange listener runs in a task of
 * its own, so the microtasks one queues run before the next listener is
 * called: as a browser runs the listeners of an event of its own, where
 * dispatchEvent from a script runs them all first. Gives back the restore.
 */
function listenAsABrowserDoes(): () => void {
  const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype;
  const tasks = new WeakMap<EventListener, EventListener>();
  const own = (type: string, listener: EventListenerOrEventListenerObject | null) => {
    if ((type !== 'focus' && type !== 'visibilitychange') || typeof listener !== 'function') {
      return listener;
    }
    let task = tasks.get(listener);
    if (!task) {
      task = function (this: EventTarget, event: Event) {
        setTimeout(() => listener.call(this, event), 0);
      };
      tasks.set(listener, task);
    }

    return task;
  };
  const adding = vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (
    this: EventTarget,
    type,
    listener,
    options,
  ) {
    add.call(this, type, own(type, listener), options);
  });
  const removing = vi.spyOn(EventTarget.prototype, 'removeEventListener').mockImplementation(function (
    this: EventTarget,
    type,
    listener,
    options,
  ) {
    remove.call(this, type, own(type, listener), options);
  });

  return () => {
    adding.mockRestore();
    removing.mockRestore();
  };
}

describe('chips in the editor', () => {
  let editor: Editor;
  let clock: Date;
  let locale: string;
  let words: typeof WORDS;
  let providers: Partial<Record<ReferenceKind, ReferenceProvider>>;
  let pressed: Mock<() => void>;
  let opened: Mock<(reference: { kind: string; id: string }) => void>;
  let canOpen: boolean;

  beforeEach(() => {
    clock = MONDAY;
    locale = 'vi';
    words = VIETNAMESE;
    providers = {};
    pressed = vi.fn();
    opened = vi.fn();
    canOpen = true;
  });

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
    document.body.removeAttribute('data-keyboard');
  });

  const create = (content: JSONContent[], editable = true) => {
    const options: ChipViewOptions = {
      provider: (kind) => providers[kind],
      locale: () => locale,
      words: () => words,
      now: () => clock,
      pressed,
      open: opened,
      canOpen: () => canOpen,
    };
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({ extend: { mention: (mention) => withChipView(mention, options) } }),
      content: { type: 'doc', content },
      editable,
    });
  };
  const chips = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('[data-type="mention"]'));
  const shown = () => chips().map((element) => element.textContent);
  const classes = (element: HTMLElement | undefined) =>
    Array.from(element?.classList ?? []).filter((name) => name.startsWith('zre-chip--'));

  it('draws a person as "@Name", with the attributes editor-core writes', () => {
    create([p(text('Hỏi '), chip('user', 'u-1', 'Mai Võ'))]);
    const [person] = chips();

    expect(person?.textContent).toBe('@Mai Võ');
    expect(person?.querySelector('svg')).toBeNull();
    expect(person?.getAttribute('data-mention-id')).toBe('u-1');
    expect(person?.getAttribute('data-mention-name')).toBe('Mai Võ');
    expect(person?.getAttribute('data-mention-type')).toBe('user');
    expect(person?.getAttribute('contenteditable')).toBe('false');
    expect(editor.view.dom.querySelector('p')?.textContent).toBe('Hỏi @Mai Võ');
  });

  it('draws a person, or a kind it does not know, with no label by its id, as chipAsText says it', () => {
    create([
      p(chip('user', 'u-1', ''), text(' '), chip('team', 'g-1', ' Design   team '), text(' '), {
        type: 'mention',
        attrs: { id: 'u-2', label: '' },
      }),
    ]);

    expect(shown()).toEqual(['@u-1', '@Design team', '@u-2']);
  });

  it('draws a person, or a kind it does not know, with neither label nor id as "@", as editor-core writes it', () => {
    create([
      p(text('Hỏi '), chip('user', '', ''), text(' và '), chip('team', '', '   '), text(' '), {
        type: 'mention',
        attrs: {},
      }),
    ]);

    // Never an empty chip, which could be neither seen nor picked out: "@" alone, as the stored HTML says it.
    expect(shown()).toEqual(['@', '@', '@']);
    expect(editor.getHTML().match(/>@<\/span>/g)).toHaveLength(3);
  });

  it('draws a task and a note by their icon and label, without "@"', () => {
    create([p(chip('task', 't-1', 'Plan the launch'), text(' '), chip('note', 'n-1', 'Meeting notes'))]);
    const [task, note] = chips();

    expect(shown()).toEqual(['Plan the launch', 'Meeting notes']);
    expect(task?.querySelector('svg')?.getAttribute('data-icon')).toBe('task_alt');
    expect(note?.querySelector('svg')?.getAttribute('data-icon')).toBe('description');
    expect(classes(task)).toEqual(['zre-chip--task']);
    expect(classes(note)).toEqual(['zre-chip--note']);
  });

  it('shows the stored label until resolve answers, then what it says now, and never writes it back', async () => {
    const tasks = fakeProvider();
    providers = { task: tasks.provider };
    create([
      p(chip('task', 't-1', 'Old title'), text(' '), chip('task', 't-2', 'Ship it'), text(' ')),
      p(chip('task', 't-3', 'Secret plan'), text(' '), chip('task', 't-4', 'Retired')),
    ]);
    const stored = editor.getJSON();
    const html = editor.getHTML();
    expect(shown()).toEqual(['Old title', 'Ship it', 'Secret plan', 'Retired']);
    await asking(tasks.asked);

    expect(tasks.asked.map((call) => call.ids)).toEqual([['t-1', 't-2', 't-3', 't-4']]);
    tasks.asked[0]?.answer({
      't-1': { access: true, label: 'New title', status: 'open' },
      't-2': { access: true, label: 'Ship it', status: 'done' },
      't-3': { access: false },
      't-4': { access: true, label: 'Retired', status: 'closed' },
    });
    await settle();

    expect(shown()).toEqual(['New title', 'Ship it, hoàn thành', 'Không có quyền truy cập', 'Retired, đã đóng']);
    const [renamed, done, denied, closed] = chips();
    expect(classes(renamed)).toEqual(['zre-chip--task']);
    expect(classes(done)).toEqual(['zre-chip--task', 'zre-chip--done']);
    expect(classes(denied)).toEqual(['zre-chip--task', 'zre-chip--denied']);
    expect(classes(closed)).toEqual(['zre-chip--task', 'zre-chip--closed']);
    // The status is said, not shown.
    expect(done?.querySelector('.zre-visually-hidden')?.textContent).toBe(', hoàn thành');
    expect(done?.querySelector('.zre-chip__label')?.textContent).toBe('Ship it');
    // Drawn only: the document, its HTML and its text keep what was stored.
    expect(editor.getJSON()).toEqual(stored);
    expect(editor.getHTML()).toBe(html);
    expect(editor.getText()).toBe('Old title Ship it \n\nSecret plan Retired');
  });

  it('asks again after a failed resolve on the next need only: the editor taking focus', async () => {
    const tasks = fakeProvider();
    providers = { task: tasks.provider };
    create([p(chip('task', 't-1', 'Plan the launch'))]);
    await asking(tasks.asked);
    tasks.asked[0]?.fail();
    await settle();
    await settle();

    expect(shown()).toEqual(['Plan the launch']);
    expect(tasks.resolve).toHaveBeenCalledTimes(1);

    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    await settle();
    expect(tasks.resolve).toHaveBeenCalledTimes(2);
    tasks.asked[1]?.answer({ 't-1': { access: true, label: 'Plan the launch again' } });
    await settle();
    expect(shown()).toEqual(['Plan the launch again']);

    // Known now: another focus asks nothing.
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    await settle();
    expect(tasks.resolve).toHaveBeenCalledTimes(2);
  });

  it('draws what became known meanwhile on the next need, asking nothing', async () => {
    const tasks = fakeProvider();
    providers = { task: tasks.provider };
    create([p(chip('task', 't-1', 'Plan the launch'))]);
    await vi.waitFor(() => expect(tasks.asked).toHaveLength(1));
    tasks.asked[0]?.fail();
    await settle();

    // Another chip of it, in another editor, say, asks and is told.
    awaitReference(tasks.provider, 'task', 't-1', () => undefined);
    await settle();
    tasks.asked[1]?.answer({ 't-1': { access: true, label: 'Plan the launch', status: 'done' } });
    await settle();
    expect(classes(chips()[0])).toEqual([`zre-chip--task`]);

    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    expect(classes(chips()[0])).toEqual(['zre-chip--task', 'zre-chip--done']);
    expect(tasks.resolve).toHaveBeenCalledTimes(2);
  });

  it('shows a task with no provider, or no resolve, by its stored label', async () => {
    providers = { note: { search: () => Promise.resolve([]) } };
    create([p(chip('task', 't-1', 'Plan the launch'), text(' '), chip('note', 'n-1', 'Meeting notes'))]);
    await settle();

    expect(shown()).toEqual(['Plan the launch', 'Meeting notes']);
  });

  it('draws a date as formatDateLabel does now, and keeps its stored label', () => {
    create([
      p(
        chip('date', '2026-12-22', 'Thứ 3, 22/12/2026'),
        text(' '),
        chip('date', '2026-12-25', 'Thứ 6, 25/12/2026'),
        text(' '),
        chip('date', 'someday', 'Some day'),
      ),
    ]);

    expect(shown()).toEqual(['Ngày mai', 'Thứ 6, 25/12', 'Some day']);
    expect(chips()[0]?.querySelector('svg')?.getAttribute('data-icon')).toBe('event');
    expect(editor.getText()).toBe('Thứ 3, 22/12/2026 Thứ 6, 25/12/2026 Some day');
  });

  it('draws the date again in a new language', () => {
    create([p(chip('date', '2026-12-22', 'Thứ 3, 22/12/2026'))]);
    expect(shown()).toEqual(['Ngày mai']);

    locale = 'en';
    words = WORDS;
    languageChanged(editor.view);

    expect(shown()).toEqual(['Tomorrow']);
  });

  it('shows a date as overdue only on an unticked to-do’s own line, once the day has passed', () => {
    const past = chip('date', '2026-12-18', 'Thứ 6, 18/12/2026');
    create([
      todo(false, p(text('Gửi báo cáo '), past)),
      todo(true, p(text('Gửi hoá đơn '), past)),
      p(text('Hạn cũ '), past),
      todo(false, p(text('Lên lịch '), chip('date', '2026-12-24', 'Thứ 5, 24/12/2026'))),
      todo(false, p(text('Dòng đầu')), p(text('Dòng sau '), past)),
    ]);
    const overdue = chips().map((element) => element.classList.contains('zre-chip--overdue'));

    expect(overdue).toEqual([true, false, false, false, false]);
    expect(chips()[0]?.querySelector('.zre-visually-hidden')?.textContent).toBe(', Quá hạn');
  });

  it('draws a to-do’s date as overdue, or not, as the to-do is ticked and unticked', () => {
    create([todo(true, p(text('Gửi báo cáo '), chip('date', '2026-12-18', 'Thứ 6, 18/12/2026')))]);
    expect(chips()[0]?.classList.contains('zre-chip--overdue')).toBe(false);

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'checked', false));
    expect(chips()[0]?.classList.contains('zre-chip--overdue')).toBe(true);

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'checked', true));
    expect(chips()[0]?.classList.contains('zre-chip--overdue')).toBe(false);
  });

  it('catches up with a new day when the editor gains focus, or the page is shown again', () => {
    create([todo(false, p(text('Họp '), chip('date', '2026-12-21', 'Thứ 2, 21/12/2026'))), p(text('Ghi chú'))]);
    expect(shown()).toEqual(['Hôm nay']);
    const before = editor.state.doc;

    clock = TUESDAY;
    // Nothing runs on a timer: the chip says today until someone comes back.
    expect(shown()).toEqual(['Hôm nay']);
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));

    expect(shown()).toEqual(['Hôm qua, Quá hạn']);
    expect(editor.state.doc).toBe(before);
    expect(editor.can().undo()).toBe(false);

    clock = new Date(2026, 11, 23, 8, 0);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(shown()).toEqual(['Thứ 2, 21/12, Quá hạn']);
  });

  it('puts the caret after a chip a click lands on, and brings up its row', () => {
    create([p(text('Xem '), chip('task', 't-1', 'Plan the launch'), text(' sau'))]);
    const [task] = chips();
    // The paragraph's start, its text, then the chip.
    const after = 1 + 'Xem '.length + 1;

    task?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(editor.state.selection.empty).toBe(true);
    expect(editor.state.selection.from).toBe(after);
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(opened).not.toHaveBeenCalled();
  });

  it('keeps a phone keyboard down that was down: the touch asks for none before the browser decides', () => {
    create([p(text('Xem '), chip('task', 't-1', 'Plan the launch'))]);
    const [task] = chips();

    task?.dispatchEvent(new Event('touchstart', { bubbles: true }));
    expect(editor.view.dom.getAttribute('inputmode')).toBe('none');
    task?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(editor.view.dom.getAttribute('inputmode')).toBe('none');
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('takes its ask for no keyboard back when the touch turns into a scroll', () => {
    create([p(text('Xem '), chip('task', 't-1', 'Plan the launch'))]);
    const [task] = chips();

    task?.dispatchEvent(new Event('touchstart', { bubbles: true }));
    task?.dispatchEvent(new Event('pointercancel', { bubbles: true }));

    expect(editor.view.dom.hasAttribute('inputmode')).toBe(false);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('keeps its press from moving focus or the caret itself', () => {
    create([p(text('Xem '), chip('task', 't-1', 'Plan the launch'))]);
    const [task] = chips();
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    task?.dispatchEvent(press);

    expect(press.defaultPrevented).toBe(true);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('opens what a chip points at from a read-only editor, and changes nothing there', () => {
    create(
      [p(chip('task', 't-1', 'Plan the launch'), text(' '), chip('date', '2026-12-22', 'Thứ 3, 22/12/2026'))],
      false,
    );
    const [task, date] = chips();
    const selection = editor.state.selection;

    task?.dispatchEvent(new Event('touchstart', { bubbles: true }));
    task?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    date?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith({ kind: 'task', id: 't-1' });
    expect(pressed).not.toHaveBeenCalled();
    expect(editor.state.selection).toBe(selection);
    expect(editor.view.dom.hasAttribute('inputmode')).toBe(false);
  });

  it('makes a chip that opens a link in a read-only editor, which Tab reaches and Enter or Space opens', () => {
    const long = 'x'.repeat(129);
    create(
      [
        p(
          chip('task', 't-1', 'Plan the launch'),
          text(' '),
          chip('user', 'mai', 'Mai Võ'),
          text(' '),
          chip('date', '2026-12-22', 'Thứ 3, 22/12/2026'),
          text(' '),
          chip('settings', 'danger', 'Odd one'),
          text(' '),
          chip('note', long, 'Long one'),
        ),
      ],
      false,
    );
    const links = () => chips().map((element) => element.getAttribute('role') === 'link' && element.tabIndex === 0);
    const key = (element: HTMLElement | undefined, name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      element?.dispatchEvent(event);

      return event.defaultPrevented;
    };

    // A day opens nothing, nor a kind or an id the host may not be asked about.
    expect(links()).toEqual([true, true, false, false, false]);
    const [task, person, , odd, longOne] = chips();
    expect(key(task, 'Enter')).toBe(true);
    expect(key(person, ' ')).toBe(true);
    expect(key(task, 'a')).toBe(false);
    odd?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    longOne?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(opened.mock.calls).toEqual([[{ kind: 'task', id: 't-1' }], [{ kind: 'user', id: 'mai' }]]);

    // None while it takes edits, and again as it stops.
    editor.setEditable(true);
    expect(links()).toEqual([false, false, false, false, false]);
    key(task, 'Enter');
    expect(opened).toHaveBeenCalledTimes(2);
    editor.setEditable(false);
    expect(links()).toEqual([true, true, false, false, false]);
  });

  it('makes no chip a link where the host opens nothing', () => {
    canOpen = false;
    create([p(chip('task', 't-1', 'Plan the launch'))], false);
    chips()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(chips()[0]?.hasAttribute('role')).toBe(false);
    expect(chips()[0]?.hasAttribute('tabindex')).toBe(false);
    expect(opened).not.toHaveBeenCalled();
  });

  describe('as what resolve said ages', () => {
    // The page's clock, which answers age by; the date chips read `clock`.
    beforeEach(() => {
      vi.setSystemTime(new Date(2026, 11, 21, 10, 0));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
    const focus = () => editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    const pageShown = () => document.dispatchEvent(new Event('visibilitychange'));
    const NOTE = [
      p(chip('task', 't-1', 'Ship'), text(' '), chip('task', 't-2', 'Secret plan'), text(' ')),
      p(chip('note', 'n-1', 'Minutes')),
    ];

    /** A note with two tasks and a note, as resolve first answers. */
    async function opened() {
      const tasks = fakeProvider();
      const notes = fakeProvider();
      providers = { task: tasks.provider, note: notes.provider };
      create(NOTE);
      await asking(tasks.asked);
      await asking(notes.asked);
      tasks.asked[0]?.answer({ 't-1': { access: true, label: 'Ship it', status: 'open' }, 't-2': { access: false } });
      notes.asked[0]?.answer({ 'n-1': { access: true, label: 'Meeting minutes' } });
      await settle();
      expect(shown()).toEqual(['Ship it', 'Không có quyền truy cập', 'Meeting minutes']);

      return { tasks, notes };
    }

    it('asks nothing again within the minute: not for a note drawn again, nor at focus or the page shown again', async () => {
      const { tasks, notes } = await opened();
      later(59_000);
      editor.destroy();
      create(NOTE);
      // Drawn from what resolve said, at once.
      expect(shown()).toEqual(['Ship it', 'Không có quyền truy cập', 'Meeting minutes']);
      focus();
      pageShown();
      await settle();

      expect(tasks.resolve).toHaveBeenCalledTimes(1);
      expect(notes.resolve).toHaveBeenCalledTimes(1);
    });

    it('draws a note opened again a minute on as resolve said, and asks again once per kind', async () => {
      const { tasks, notes } = await opened();
      later(61_000);
      editor.destroy();
      create(NOTE);

      // No flicker: what resolve said is drawn at once, as the chips ask again.
      expect(shown()).toEqual(['Ship it', 'Không có quyền truy cập', 'Meeting minutes']);
      await settle();
      expect(tasks.asked.map((call) => call.ids)).toEqual([
        ['t-1', 't-2'],
        ['t-1', 't-2'],
      ]);
      expect(notes.asked.map((call) => call.ids)).toEqual([['n-1'], ['n-1']]);

      tasks.asked[1]?.answer({
        't-1': { access: true, label: 'Ship it', status: 'done' },
        't-2': { access: true, label: 'Secret plan' },
      });
      notes.asked[1]?.answer({ 'n-1': { access: true, label: 'Meeting minutes' } });
      await settle();
      expect(shown()).toEqual(['Ship it, hoàn thành', 'Secret plan', 'Meeting minutes']);
    });

    it('asks again at the editor’s focus once an answer is a minute old, and at the page shown again', async () => {
      const { tasks, notes } = await opened();
      later(61_000);
      focus();
      await settle();
      expect(tasks.asked.map((call) => call.ids)).toEqual([
        ['t-1', 't-2'],
        ['t-1', 't-2'],
      ]);
      expect(notes.asked.map((call) => call.ids)).toEqual([['n-1'], ['n-1']]);
      tasks.asked[1]?.answer({ 't-1': { access: true, label: 'Ship it' }, 't-2': { access: false } });
      notes.asked[1]?.answer({ 'n-1': { access: true, label: 'Meeting minutes' } });
      await settle();

      // A minute on again, the page hidden asks nothing, and shown again asks once per kind.
      later(61_000);
      const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      pageShown();
      await settle();
      expect(tasks.resolve).toHaveBeenCalledTimes(2);
      hidden.mockRestore();
      pageShown();
      await settle();
      expect(tasks.asked[2]?.ids).toEqual(['t-1', 't-2']);
      expect(notes.asked[2]?.ids).toEqual(['n-1']);
    });

    it('keeps drawing the old answer while it is asked for again, and where that fails, until the new one comes', async () => {
      const { tasks } = await opened();
      later(61_000);
      focus();
      await settle();
      expect(tasks.resolve).toHaveBeenCalledTimes(2);
      expect(shown()).toEqual(['Ship it', 'Không có quyền truy cập', 'Meeting minutes']);
      tasks.asked[1]?.fail();
      await settle();
      expect(shown()).toEqual(['Ship it', 'Không có quyền truy cập', 'Meeting minutes']);

      // Still stale: the next need asks again, and the chips draw what it says.
      focus();
      await settle();
      expect(tasks.resolve).toHaveBeenCalledTimes(3);
      tasks.asked[2]?.answer({
        't-1': { access: true, label: 'Ship it', status: 'done' },
        't-2': { access: true, label: 'Secret plan', status: 'open' },
      });
      await settle();
      expect(shown()).toEqual(['Ship it, hoàn thành', 'Secret plan', 'Meeting minutes']);
      const [done, granted] = chips();
      expect(classes(done)).toEqual(['zre-chip--task', 'zre-chip--done']);
      expect(classes(granted)).toEqual(['zre-chip--task']);
    });

    it('draws nothing anew as an answer turns a minute old, nor when the one asked for again says the same', async () => {
      const { tasks, notes } = await opened();
      /** Every chip with what it holds, and the classes it has: kept as they are while nothing changes. */
      const drawn = () => chips().flatMap((each) => [each, ...each.childNodes]);
      const before = drawn();
      const looks = chips().map((each) => each.className);
      const same = () => {
        const now = drawn();
        expect(now).toHaveLength(before.length);
        now.forEach((node, index) => expect(node).toBe(before[index]));
        expect(chips().map((each) => each.className)).toEqual(looks);
      };

      // Stale, with no need yet: nothing asked, nothing drawn.
      later(61_000);
      await settle();
      expect(tasks.resolve).toHaveBeenCalledTimes(1);
      same();

      // Asked again at a need, and answered as before: the chips are left as they were.
      focus();
      await settle();
      tasks.asked[1]?.answer({ 't-1': { access: true, label: 'Ship it', status: 'open' }, 't-2': { access: false } });
      notes.asked[1]?.answer({ 'n-1': { access: true, label: 'Meeting minutes' } });
      await settle();
      expect(tasks.resolve).toHaveBeenCalledTimes(2);
      same();
    });

    it('makes no second call at a need while its call is on its way, nor aborts that one', async () => {
      const tasks = fakeProvider();
      providers = { task: tasks.provider };
      create([p(chip('task', 't-1', 'Ship'))]);
      await asking(tasks.asked);
      focus();
      pageShown();
      await settle();

      expect(tasks.resolve).toHaveBeenCalledTimes(1);
      expect(tasks.asked[0]?.signal.aborted).toBe(false);
      tasks.asked[0]?.answer({ 't-1': { access: true, label: 'Ship it' } });
      await settle();
      expect(shown()).toEqual(['Ship it']);
    });

    it('asks once per kind for an editor’s chips at a focus the browser fires, however many chips', async () => {
      const restore = listenAsABrowserDoes();
      try {
        const tasks = fakeProvider();
        providers = { task: tasks.provider };
        const ids = Array.from({ length: 12 }, (_, index) => `t-${index + 1}`);
        create([p(...ids.flatMap((id) => [chip('task', id, id), text(' ')]))]);
        await asking(tasks.asked);
        tasks.asked[0]?.answer(Object.fromEntries(ids.map((id) => [id, { access: true, label: `Task ${id}` }])));
        await settle();

        later(61_000);
        focus();
        await vi.waitFor(() => expect(tasks.asked).toHaveLength(2));
        await settle();
        await settle();
        expect(tasks.asked[1]?.ids).toEqual(ids);
        expect(tasks.asked).toHaveLength(2);
      } finally {
        restore();
      }
    });

    it('asks once per kind for every editor’s chips when the browser shows the page again', async () => {
      const restore = listenAsABrowserDoes();
      const other = { current: null as Editor | null };
      try {
        const tasks = fakeProvider();
        providers = { task: tasks.provider };
        create([p(chip('task', 't-1', 'Ship'))]);
        other.current = new Editor({
          element: document.body.appendChild(document.createElement('div')),
          extensions: createSchemaExtensions({
            extend: {
              mention: (mention) =>
                withChipView(mention, {
                  provider: (kind) => providers[kind],
                  locale: () => locale,
                  words: () => words,
                  pressed: () => undefined,
                  open: () => undefined,
                  canOpen: () => false,
                }),
            },
          }),
          content: { type: 'doc', content: [p(chip('task', 't-2', 'Plan'))] },
        });
        await asking(tasks.asked);
        await settle();
        expect(tasks.asked.map((call) => call.ids)).toEqual([['t-1', 't-2']]);
        tasks.asked[0]?.answer({
          't-1': { access: true, label: 'Ship it' },
          't-2': { access: true, label: 'Plan it' },
        });
        await settle();

        later(61_000);
        pageShown();
        await vi.waitFor(() => expect(tasks.asked).toHaveLength(2));
        await settle();
        await settle();
        expect(tasks.asked.map((call) => call.ids)).toEqual([
          ['t-1', 't-2'],
          ['t-1', 't-2'],
        ]);
      } finally {
        other.current?.destroy();
        restore();
      }
    });
  });
});
