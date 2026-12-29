import type { JSONContent } from '@tiptap/core';

import { liveChips } from './live-chips.js';
import type { ReferenceState } from './models/reference-state.model.js';
import type { ReferenceStates } from './models/reference-states.model.js';
import { docToDisplayHtml, renderRichContent } from './render-rich-content.js';
import { ENGLISH_TEXTS, VIETNAMESE_TEXTS } from './rich-content-texts.js';

const chip = (kind: string, id: string, label = `Stored ${id}`): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});
const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const todo = (checked: boolean, ...content: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content,
});
const todos = (...content: JSONContent[]): JSONContent => ({ type: 'taskList', content });

describe('the chips of a read view', () => {
  let root: HTMLElement;
  let states: Record<string, ReferenceState>;
  let resolve: ReturnType<typeof vi.fn<NonNullable<ReferenceStates['resolve']>>>;
  let undo: (() => void) | undefined;

  const draw = (...content: JSONContent[]) => {
    root.innerHTML = docToDisplayHtml({ type: 'doc', content });
  };
  const wire = (locale: string | undefined = undefined, texts = ENGLISH_TEXTS) => {
    const provider: ReferenceStates = { resolve };
    undo = liveChips(root, { references: { task: provider, note: provider }, locale, texts });
  };
  /** Lets the ids go out and the answer come back. */
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const chips = () => [...root.querySelectorAll<HTMLElement>('.zdoc-mention')];
  /** Each chip's words, and what it says of itself in its classes. */
  const shown = () =>
    chips().map((each) => [
      each.textContent,
      [...each.classList].filter((name) => /--(done|closed|denied|overdue)$/.test(name)).join(),
    ]);
  const boxes = () =>
    [...root.querySelectorAll('.zdoc-task')].map((item) => [
      item.classList.contains('zdoc-task--checked'),
      item.querySelector(':scope > .zdoc-task__box')?.getAttribute('aria-checked') === 'true',
    ]);
  const ticked = () => {
    const both = boxes();
    // The box and its line say the same.
    expect(both.every(([line, box]) => line === box)).toBe(true);

    return both.map(([line]) => line);
  };
  const showPage = (state: 'hidden' | 'visible') => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 25, 9) });
    root = document.body.appendChild(document.createElement('div'));
    states = {};
    resolve = vi.fn(async (ids) => Object.fromEntries(ids.flatMap((id) => (states[id] ? [[id, states[id]]] : []))));
  });
  afterEach(() => {
    undo?.();
    undo = undefined;
    root.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('say what they point at now, asked once for a kind, and what was stored until then or for want of an answer', async () => {
    states = {
      t1: { access: true, label: 'Plan the launch', status: 'done' },
      t2: { access: true, status: 'closed' },
      t3: { access: false, label: 'Secret' },
      n1: { access: true, label: 'Renamed' },
    };
    draw(
      p(chip('task', 't1'), text(' '), chip('task', 't2'), chip('task', 't3'), chip('task', 't4')),
      p(chip('note', 'n1'), chip('user', 'mai', 'Mai Võ'), chip('event', 'e1')),
    );
    wire();
    expect(shown().map(([words]) => words)).toEqual([
      'Stored t1',
      'Stored t2',
      'Stored t3',
      'Stored t4',
      'Stored n1',
      '@Mai Võ',
      'Stored e1',
    ]);

    await settle();
    expect(shown()).toEqual([
      ['Plan the launch, done', 'zdoc-mention--done'],
      ['Stored t2, closed', 'zdoc-mention--closed'],
      ['No access', 'zdoc-mention--denied'],
      ['Stored t4', ''],
      ['Renamed', ''],
      ['@Mai Võ', ''],
      ['Stored e1', ''],
    ]);
    expect(resolve.mock.calls.map(([ids]) => ids)).toEqual([['t1', 't2', 't3', 't4'], ['n1']]);
    // Its icon stays, and only the title is crossed out.
    expect(chips()[0].querySelector('.zdoc-mention__icon')).not.toBeNull();
    expect(chips()[0].querySelector('.zdoc-mention__label')?.textContent).toBe('Plan the launch');
    expect(chips()[0].querySelector('.zdoc-visually-hidden')?.textContent).toBe(', done');
  });

  it('read a day as today has it, in the reader’s language, and overdue on a to-do still open alone', () => {
    draw(
      p(chip('date', '2026-12-26', 'Sat 26 Dec 2026'), chip('date', '2026-12-24')),
      todos(
        todo(false, p(chip('date', '2026-12-24')), p(chip('date', '2026-12-24'))),
        todo(true, p(chip('date', '2026-12-24'))),
        todo(false, p(chip('date', '2026-12-25'))),
      ),
    );
    wire('vi-VN', VIETNAMESE_TEXTS);

    expect(shown()).toEqual([
      ['Ngày mai', ''],
      ['Hôm qua', ''],
      ['Hôm qua, Quá hạn', 'zdoc-mention--overdue'],
      ['Hôm qua', ''],
      ['Hôm qua', ''],
      ['Hôm nay', ''],
    ]);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('leave a day as it was stored where no language is told, overdue all the same', () => {
    draw(todos(todo(false, p(chip('date', '2026-12-24', 'Thu 24 Dec 2026')))));
    wire();

    expect(shown()).toEqual([['Thu 24 Dec 2026, Overdue', 'zdoc-mention--overdue']]);
  });

  it('catch up with a new day as the page is shown again', () => {
    draw(todos(todo(false, p(chip('date', '2026-12-25')))));
    wire('en');
    expect(shown()).toEqual([['Today', '']]);

    vi.setSystemTime(new Date(2026, 11, 26, 8));
    showPage('visible');
    expect(shown()).toEqual([['Yesterday, Overdue', 'zdoc-mention--overdue']]);
  });

  describe('beside a to-do', () => {
    const own = (status: ReferenceState['status']): ReferenceState => ({ access: true, status, own: true });

    it('show in its box whether the task made of it is done', async () => {
      states = { t1: own('done'), t2: own('open'), t3: own('closed'), t4: { access: true, status: 'done' } };
      draw(
        todos(
          todo(false, p(text('A '), chip('task', 't1'))),
          todo(true, p(chip('task', 't2'))),
          todo(true, p(chip('task', 't3'))),
          // Linked by hand: another's task.
          todo(false, p(chip('task', 't4'))),
          todo(true, p(text('None'))),
        ),
      );
      wire();
      expect(ticked()).toEqual([false, true, true, false, true]);
      await settle();

      expect(ticked()).toEqual([true, false, true, false, true]);
    });

    it('leave it alone with two such tasks, a task on another line, or one a to-do before it has', async () => {
      states = { t1: own('done'), t2: own('done'), t3: own('done') };
      draw(
        todos(
          todo(false, p(chip('task', 't1'), chip('task', 't2'))),
          todo(false, p(text('Under it')), p(chip('task', 't3')), todos(todo(false, p(chip('task', 't3'))))),
          todo(false, p(chip('task', 't3'))),
          // The first with it alone.
          todo(false, p(chip('task', 't1'))),
        ),
        p(chip('task', 't2')),
      );
      wire();
      await settle();

      expect(ticked()).toEqual([false, false, true, false, true]);
    });

    it('make a day on its line overdue no more once the task is done', async () => {
      states = { t1: own('done') };
      draw(todos(todo(false, p(chip('task', 't1'), chip('date', '2026-12-24')))));
      wire('en');
      expect(shown()[1]).toEqual(['Yesterday, Overdue', 'zdoc-mention--overdue']);
      await settle();

      expect(shown()[1]).toEqual(['Yesterday', '']);
    });

    it('put the box back where the task is no longer this document’s', async () => {
      states = { t1: own('done') };
      draw(todos(todo(false, p(chip('task', 't1')))));
      wire();
      await settle();
      expect(ticked()).toEqual([true]);

      states = { t1: { access: true, status: 'done' } };
      vi.advanceTimersByTime(61_000);
      showPage('visible');
      await settle();
      expect(ticked()).toEqual([false]);
    });
  });

  describe('alone on their line, with a picture of what they point at', () => {
    /** Its address is another in each test: one that did not load is known to for the whole page. */
    let PLAN = { src: '', width: 1600, height: 900 };
    let run = 0;
    const TALL = { src: '/files/tall/inline', width: 300, height: 600 };
    /** Moved by hand: jsdom has none. */
    let screens: { near: (target: Element | undefined) => void; targets: Set<Element> }[];

    const wireDrawings = () => {
      undo = liveChips(root, { references: { drawing: { resolve } }, locale: undefined, texts: ENGLISH_TEXTS });
    };
    /** Each paragraph's words, and the picture under it with the room it has. */
    const lines = () =>
      [...root.querySelectorAll('p')].map((line) => [
        line.textContent,
        line.querySelector('img')?.getAttribute('src') ?? null,
        line.classList.contains('zdoc-picture-line') ? line.getAttribute('style') : null,
      ]);
    const drawing = (id: string) => chip('drawing', id);

    beforeEach(() => {
      PLAN = { ...PLAN, src: `https://cdn.example/plan-${(run += 1)}.png` };
      states = {
        plan: { access: true, label: 'Sơ đồ bàn', picture: PLAN },
        tall: { access: true, picture: TALL },
        none: { access: true },
        secret: { access: false },
      };
      screens = [];
    });
    afterEach(() => vi.unstubAllGlobals());

    it('show it under the line, as large as it is, in the chip’s own link, and the markup as it was once undone', async () => {
      const at = ({ kind, id }: { kind: string; id: string }) => `https://app.example/${kind}/${id}`;
      root.innerHTML = renderRichContent(
        {
          type: 'doc',
          content: [
            p(drawing('plan'), text(' ')),
            { ...p(drawing('tall')), attrs: { textAlign: 'center' } },
            p(drawing('none')),
            p(drawing('secret')),
            p(drawing('gone')),
          ],
        },
        ENGLISH_TEXTS,
        { referenceUrl: at },
      );
      const before = root.innerHTML;
      wireDrawings();
      expect(root.querySelector('img')).toBeNull();
      await settle();

      expect(lines()).toEqual([
        ['Sơ đồ bàn ', PLAN.src, `--zdoc-picture-width: 1600px; --zdoc-picture-ratio: ${1600 / 900};`],
        ['Stored tall', TALL.src, '--zdoc-picture-width: 300px; --zdoc-picture-ratio: 0.5;'],
        ['Stored none', null, null],
        ['No access', null, null],
        ['Stored gone', null, null],
      ]);
      const [image] = root.querySelectorAll('img');
      expect(image).toMatchObject({
        alt: '',
        width: 1600,
        height: 900,
        loading: 'lazy',
        referrerPolicy: 'no-referrer',
      });
      expect(image.draggable).toBe(false);
      expect(image.closest('a')?.getAttribute('href')).toBe('https://app.example/drawing/plan');
      // Its name is still what is read out, and its icon there.
      expect(image.closest('a')?.querySelector('.zdoc-mention__icon')).not.toBeNull();
      expect([...root.querySelectorAll('p')][1].className).toBe('zdoc-align-center zdoc-picture-line');

      undo?.();
      expect(root.innerHTML).toBe(before);
    });

    it('stay a name in a sentence, beside another, in a heading, a list, a to-do and a table', async () => {
      const cell = (...content: JSONContent[]) => ({ type: 'tableCell', content });
      draw(
        p(text('See '), drawing('plan')),
        p(drawing('plan'), text(' for tonight')),
        p(drawing('plan'), drawing('plan')),
        p(drawing('plan'), { type: 'hardBreak' }),
        { type: 'heading', attrs: { level: 2 }, content: [drawing('plan')] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [p(drawing('plan'))] }] },
        todos(todo(false, p(drawing('plan')))),
        { type: 'table', content: [{ type: 'tableRow', content: [cell(p(drawing('plan')))] }] },
      );
      wireDrawings();
      await settle();

      expect(chips()).toHaveLength(9);
      expect(root.querySelector('img, .zdoc-picture-line')).toBeNull();
    });

    it('have it in a quote, a callout and a section, and on a page that lists its texts', async () => {
      const page = document.body.appendChild(document.createElement('ul'));
      page.append(document.createElement('li'));
      page.firstElementChild?.append(root);
      draw(
        p(drawing('plan')),
        { type: 'blockquote', content: [p(drawing('plan'))] },
        { type: 'callout', content: [p({ ...drawing('plan'), marks: [{ type: 'bold' }] })] },
        {
          type: 'details',
          content: [
            { type: 'detailsSummary', content: [text('Plans')] },
            { type: 'detailsContent', content: [p(drawing('plan'))] },
          ],
        },
      );
      wireDrawings();
      await settle();

      expect(root.querySelectorAll('.zdoc-picture-line img')).toHaveLength(4);
      page.replaceWith(root);
    });

    it('have it as their line comes near the screen, and not before', async () => {
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          public readonly targets = new Set<Element>();
          public readonly observe = (target: Element) => this.targets.add(target);
          public readonly unobserve = (target: Element) => this.targets.delete(target);
          public readonly disconnect = () => this.targets.clear();

          public constructor(tell: IntersectionObserverCallback) {
            const near = (target: Element | undefined) =>
              target && this.targets.has(target)
                ? tell([{ target, isIntersecting: true } as IntersectionObserverEntry], this as never)
                : undefined;
            screens.push({ near, targets: this.targets });
          }
        },
      );
      draw(p(drawing('plan')), p(drawing('tall')), p(text('In '), drawing('plan')));
      wireDrawings();
      await settle();
      const [first, second] = root.querySelectorAll('p');
      expect(lines().map(([, picture]) => picture)).toEqual([null, null, null]);
      // The name is there all the same.
      expect(first.textContent).toBe('Sơ đồ bàn');
      expect([...screens[0].targets]).toEqual([first, second]);

      screens[0].near(second);
      expect(lines().map(([, picture]) => picture)).toEqual([null, TALL.src, null]);
      screens[0].near(first);
      expect(lines().map(([, picture]) => picture)).toEqual([PLAN.src, TALL.src, null]);
      undo?.();
      expect(screens[0].targets.size).toBe(0);
    });

    it('are a name again where it does not load, and have the one there is by now', async () => {
      draw(p(drawing('plan')), p(drawing('tall')));
      wireDrawings();
      await settle();
      expect(resolve).toHaveBeenCalledTimes(1);

      // Some time on, the drawing is another, and its old picture gone.
      await vi.advanceTimersByTimeAsync(5_000);
      const next = { ...PLAN, src: 'https://cdn.example/plan-newer.png' };
      states['plan'] = { access: true, label: 'Sơ đồ bàn', picture: next };
      root.querySelector('img')?.dispatchEvent(new Event('error'));
      expect(lines()[0]).toEqual(['Sơ đồ bàn', null, null]);
      expect(lines()[1][1]).toBe(TALL.src);
      await settle();

      expect(resolve.mock.calls.map(([ids]) => ids)).toEqual([['plan', 'tall'], ['plan']]);
      expect(lines()[0][1]).toBe(next.src);
    });

    it('ask no more than once for one that is gone for good, and try it again a minute later', async () => {
      draw(p(drawing('plan')));
      wireDrawings();
      await settle();
      root.querySelector('img')?.dispatchEvent(new Event('error'));
      await settle();
      // Said a moment ago: asked again, it would be the same.
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(root.querySelector('img')).toBeNull();

      await vi.advanceTimersByTimeAsync(61_000);
      showPage('visible');
      await settle();
      expect(lines()[0][1]).toBe(PLAN.src);
      root.querySelector('img')?.dispatchEvent(new Event('error'));
      await settle();
      expect(root.querySelector('img')).toBeNull();
    });
  });

  it('ask again as the page is shown again, a minute later, and keep what they showed where nobody answers', async () => {
    states = { t1: { access: true, label: 'Plan', status: 'open' } };
    draw(p(chip('task', 't1')));
    wire();
    await settle();
    showPage('hidden');
    showPage('visible');
    await settle();
    expect(resolve).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(61_000);
    resolve.mockRejectedValueOnce(new Error('Offline'));
    showPage('hidden');
    await settle();
    expect(resolve).toHaveBeenCalledTimes(1);
    showPage('visible');
    await settle();
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(shown()).toEqual([['Plan', '']]);

    states = { t1: { access: true, label: 'Plan', status: 'done' } };
    showPage('visible');
    await settle();
    expect(shown()).toEqual([['Plan, done', 'zdoc-mention--done']]);
  });

  it('are as the markup has them once undone, and hear no answer that comes after', async () => {
    states = { t1: { access: true, label: 'Plan', status: 'done', own: true } };
    draw(todos(todo(false, p(chip('task', 't1'), chip('date', '2026-12-24')))));
    const drawn = root.innerHTML;
    wire('en');
    await settle();
    expect(root.innerHTML).not.toBe(drawn);
    undo?.();
    expect(root.innerHTML).toBe(drawn);

    // Gone while it was asked: nobody waits for the answer any more.
    wire('en');
    let answer: (states: Record<string, ReferenceState>) => void = () => undefined;
    resolve.mockImplementationOnce(() => new Promise((answered) => (answer = answered)));
    vi.advanceTimersByTime(61_000);
    showPage('visible');
    await settle();
    expect(resolve).toHaveBeenCalledTimes(2);
    undo?.();
    expect((resolve.mock.lastCall?.[1] as { signal: AbortSignal }).signal.aborted).toBe(true);
    answer(states);
    await settle();
    expect(root.innerHTML).toBe(drawn);
  });

  it('are left alone where a class was made up: no id, or one that cannot be read', () => {
    root.innerHTML =
      '<span class="zdoc-mention zdoc-mention--task">A</span>' +
      '<span class="zdoc-mention zdoc-mention--task zdoc-ref-%E0%A4%A">B</span>' +
      '<span class="zdoc-mention zdoc-mention--task zdoc-ref-t1"></span>';
    const drawn = root.innerHTML;
    wire();

    expect(root.innerHTML).toBe(drawn);
    expect(resolve).not.toHaveBeenCalled();
  });
});
