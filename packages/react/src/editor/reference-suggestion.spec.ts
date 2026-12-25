import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import type { Mock } from 'vitest';

import type { ReferenceItem } from '../models/reference-item.model.js';
import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';

import { createReferenceSuggestion, readReferenceItems, referenceQuery, shareOut } from './reference-suggestion.js';
import { createSuggestionMenu, markSuggestionListDrawn } from './suggestion-menu.js';

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

/** Lets the suggestion's view update, its search and the list's writes run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const TASKS: readonly ReferenceItem[] = [
  { id: 't-1', label: 'Sửa lỗi đăng nhập', detail: 'Ứng dụng' },
  { id: 't-2', label: 'Viết tài liệu cài đặt', detail: 'Tài liệu' },
  { id: 't-3', label: 'Việc tuần này' },
];
const NOTES: readonly ReferenceItem[] = [
  { id: 'n-1', label: 'Kế hoạch quý' },
  { id: 'n-2', label: 'Biên bản họp' },
];

/** A search as a host's might be: by the start of a word, case and tone marks ignored. */
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/giu, 'd').toLowerCase();
const searchIn = (items: readonly ReferenceItem[]) => (query: string) =>
  Promise.resolve(items.filter((item) => !query || fold(item.label).includes(fold(query))));

type Search = Mock<ReferenceProvider['search']>;

describe('the "#" and "[[" lists', () => {
  let editor: Editor;
  let menu: ReturnType<typeof createSuggestionMenu>;
  let tasks: Search;
  let notes: Search;
  let lent: Partial<Record<ReferenceKind, ReferenceProvider>>;
  /** As the editor hands them over (chipKit): the kinds the host lends now, in order. */
  const providersOf = (kinds: readonly ReferenceKind[]) =>
    kinds.flatMap((kind): [ReferenceKind, ReferenceProvider][] => (lent[kind] ? [[kind, lent[kind]]] : []));

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    tasks = vi.fn<ReferenceProvider['search']>(searchIn(TASKS));
    notes = vi.fn<ReferenceProvider['search']>(searchIn(NOTES));
    lent = { task: { search: tasks }, note: { search: notes } };
  });

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  const create = (content: JSONContent[], options: { editable?: boolean; delay?: number } = {}) => {
    menu = createSuggestionMenu();
    // The keys are a list's only while an editor draws it, as its root marks: this menu's, from the start.
    markSuggestionListDrawn(menu, true);
    const delay = options.delay ?? 0;
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions(),
        createReferenceSuggestion({ kind: 'task', providers: () => providersOf(['task']), menu, delay }),
        createReferenceSuggestion({
          kind: 'note',
          providers: () => providersOf(['note', 'event', 'project', 'drawing']),
          menu,
          delay,
        }),
      ],
      content: { type: 'doc', content },
      editable: options.editable ?? true,
    });
  };
  /** The caret at the end of the document's last textblock. */
  const toEnd = () => editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  /** Text as ProseMirror reads it from the page: through the input rules first, as a key's letter. */
  const type = (value: string) => {
    for (const letter of value) {
      const { from, to } = editor.state.selection;
      const handled = editor.view.someProp('handleTextInput', (handle) =>
        handle(editor.view, from, to, letter, () => editor.state.tr.insertText(letter, from, to)),
      );
      if (!handled) {
        editor.view.dispatch(editor.state.tr.insertText(letter, from, to));
      }
    }
  };
  /**
   * A word as a phone's keyboard or Telex types it: composed in place, each
   * step replacing the last, inside a composition, then committed.
   */
  const compose = (...steps: string[]) => {
    const dom = editor.view.dom;
    dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    expect(editor.view.composing).toBe(true);
    const from = editor.state.selection.from;
    let length = 0;
    for (const step of steps) {
      editor.view.dispatch(editor.state.tr.insertText(step, from, from + length));
      length = step.length;
      dom.dispatchEvent(new CompositionEvent('compositionupdate', { data: step }));
    }
    dom.dispatchEvent(new CompositionEvent('compositionend', { data: steps[steps.length - 1] ?? '' }));
  };
  const press = (key: string) =>
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const shown = () => menu.get().items.map((item) => item.name);
  const blocks = () =>
    ((editor.getJSON() as JSONContent).content ?? []).map(
      (block) =>
        `${block.type}${block.attrs?.['level'] ?? ''}:${(block.content ?? []).map((n) => n.text ?? '').join('')}`,
    );
  const firstLine = () => editor.getJSON().content?.[0]?.content ?? [];

  describe('"[[" for all the host lends but tasks', () => {
    const finds = (...labels: string[]) =>
      vi.fn<ReferenceProvider['search']>(() => Promise.resolve(labels.map((label) => ({ id: label, label }))));

    it('asks each kind at once, lists what each found under its icon, and puts in a chip of the kind picked', async () => {
      const events = finds('Họp quý');
      const projects = finds('Quý bốn');
      lent = { ...lent, event: { search: events }, project: { search: projects } };
      create([p(text('Xem'))]);
      toEnd();
      type(' [[quy');
      await settle();

      expect([notes, events, projects].map((search) => search.mock.lastCall?.[0])).toEqual(['quy', 'quy', 'quy']);
      expect(tasks).not.toHaveBeenCalled();
      expect(menu.get()).toMatchObject({ open: true, kind: 'note', mixed: true });
      expect(menu.get().items.map(({ name, icon }) => [name, icon])).toEqual([
        ['Kế hoạch quý', 'description'],
        ['Họp quý', 'event_note'],
        ['Quý bốn', 'folder'],
      ]);

      press('ArrowDown');
      press('Enter');
      await settle();
      expect(firstLine()).toEqual([
        text('Xem '),
        { type: 'mention', attrs: { id: 'Họp quý', label: 'Họp quý', kind: 'event' } },
        text(' '),
      ]);
    });

    it('is the list of notes alone where the host lends nothing else, and opens for an event alone', async () => {
      create([p(text('Xem'))]);
      toEnd();
      type(' [[quy');
      await settle();
      expect(menu.get()).toMatchObject({ open: true, mixed: false });
      editor.destroy();

      lent = { event: { search: finds('Họp quý') } };
      create([p(text('Xem'))]);
      toEnd();
      type(' [[quy');
      await settle();
      expect(shown()).toEqual(['Họp quý']);
    });

    it('lists what the others found when one kind cannot be searched, and says so only when they found nothing', async () => {
      const down = vi.fn<ReferenceProvider['search']>(() => Promise.reject(new Error('offline')));
      lent = { ...lent, event: { search: down } };
      create([p(text('Xem'))]);
      toEnd();
      type(' [[quy');
      await settle();
      expect(shown()).toEqual(['Kế hoạch quý']);
      expect(menu.get().failed).toBeFalsy();

      type('xyz');
      await settle();
      expect(menu.get()).toMatchObject({ open: true, failed: true, items: [] });
      // It has not found nothing: the next word is asked about too.
      type(' nua');
      await settle();
      expect(down.mock.lastCall?.[0]).toBe('quyxyz nua');
    });

    it('keeps two things apart that have one id, each of its kind', async () => {
      const same = () => Promise.resolve([{ id: '7', label: 'Bảy' }]);
      lent = { note: { search: same }, drawing: { search: same } };
      create([p(text('Xem'))]);
      toEnd();
      type(' [[b');
      await settle();
      expect(new Set(menu.get().items.map(({ id }) => id)).size).toBe(2);
      press('ArrowDown');
      press('Enter');
      await settle();
      expect(firstLine()[1]).toEqual({ type: 'mention', attrs: { id: '7', label: 'Bảy', kind: 'drawing' } });
    });

    it('shares the list out, so that many of one kind never hide the one of another', () => {
      const many = Array.from({ length: 12 }, (_, index) => `n${index}`);
      expect(shareOut([many, ['e0'], [], ['d0', 'd1']])).toEqual(['n0', 'n1', 'n2', 'n3', 'n4', 'e0', 'd0', 'd1']);
      expect(shareOut([many])).toEqual(many.slice(0, 8));
      expect(shareOut([['n0'], many], 3)).toEqual(['n0', 'n0', 'n1']);
      expect(shareOut([])).toEqual([]);
    });
  });

  describe('"#" for tasks', () => {
    it('lists tasks after "#" and one character, with each one\'s detail', async () => {
      create([p(text('Xem'))]);
      toEnd();
      type(' #s');
      await settle();

      expect(tasks).toHaveBeenCalledTimes(1);
      expect(tasks.mock.calls[0]?.[0]).toBe('s');
      expect(menu.get()).toMatchObject({ open: true, kind: 'task' });
      expect(menu.get().items[0]).toMatchObject({
        id: 't-1',
        name: 'Sửa lỗi đăng nhập',
        detail: 'Ứng dụng',
        icon: 'task_alt',
      });
    });

    it.each([
      ['# ', 'heading1:'],
      ['## ', 'heading2:'],
      ['### ', 'heading3:'],
    ])('never opens for "%s": the heading forms as it always has', async (typed, heading) => {
      create([p()]);
      toEnd();
      for (const letter of typed) {
        type(letter);
        await settle();
        expect(menu.get().open).toBe(false);
      }

      // The schema keeps a paragraph after a last heading (TrailingNode).
      expect(blocks()).toEqual([heading, 'paragraph:']);
      expect(tasks).not.toHaveBeenCalled();
    });

    it('never opens for "#" followed by "#" or a space, and never inside a word ("C#")', async () => {
      create([p(text('##a'))]);
      toEnd();
      await settle();
      editor.destroy();

      create([p(text('# a'))]);
      toEnd();
      await settle();
      editor.destroy();

      create([p(text('Học C#a'))]);
      toEnd();
      await settle();
      editor.destroy();

      // Nor right after bold text: the text node starts there, the word does not.
      create([p(text('C', [{ type: 'bold' }]), text('#a'))]);
      toEnd();
      await settle();

      expect(tasks).not.toHaveBeenCalled();
      expect(menu.get().open).toBe(false);
    });

    it('inserts the chip and a space in place of "#query", and Enter picks the highlighted one', async () => {
      create([p(text('Xem'))]);
      toEnd();
      type(' #vi');
      await settle();
      expect(shown()).toEqual(['Viết tài liệu cài đặt', 'Việc tuần này']);

      press('ArrowDown');
      press('Enter');
      await settle();

      expect(firstLine()).toEqual([
        text('Xem '),
        { type: 'mention', attrs: { id: 't-3', label: 'Việc tuần này', kind: 'task' } },
        text(' '),
      ]);
      expect(menu.get().open).toBe(false);
      expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1);
    });

    it('reuses a space already after the query', async () => {
      create([p(text('Xem #sửa nhé'))]);
      editor.commands.setTextSelection(1 + 'Xem #sửa'.length);
      await settle();
      const first = menu.get().items[0];

      menu.get().select?.(first as NonNullable<typeof first>);

      expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '[chip]')).toBe('Xem [chip] nhé');
    });

    it('takes spaces, as names have them, and closes once nothing matches, leaving Enter to the editor', async () => {
      create([p()]);
      toEnd();
      type('#viết tài');
      await settle();
      expect(shown()).toEqual(['Viết tài liệu cài đặt']);

      type(' xyz');
      await settle();
      expect(menu.get().open).toBe(false);
      press('Enter');
      expect(blocks()).toEqual(['paragraph:#viết tài xyz', 'paragraph:']);
    });

    it('asks no more once a query found nothing, while it only grows, and asks again once it is shorter', async () => {
      create([p()]);
      toEnd();
      type('#1');
      await settle();
      expect(tasks).toHaveBeenCalledTimes(1);

      type(' is the plan');
      await settle();
      expect(tasks).toHaveBeenCalledTimes(1);
      expect(menu.get().open).toBe(false);

      // Back to "#": still a trigger, but not one with a query; then a new one.
      const end = editor.state.selection.from;
      editor.view.dispatch(editor.state.tr.delete(end - ' is the plan'.length - 1, end));
      type('v');
      await settle();
      expect(tasks).toHaveBeenCalledTimes(2);
      expect(tasks.mock.calls[1]?.[0]).toBe('v');
      expect(menu.get().open).toBe(true);
    });

    it('asks again for a longer word after a query that found nothing: a host may need more of it', async () => {
      // A host that finds nothing for one letter, as a search of whole words might.
      tasks.mockImplementation((query) => searchIn(TASKS)(query.length < 2 ? '\u0000' : query));
      create([p()]);
      toEnd();
      type('#s');
      await settle();
      expect(menu.get().open).toBe(false);

      type('ử');
      await settle();
      expect(tasks.mock.calls.map(([query]) => query)).toEqual(['s', 'sử']);
      expect(shown()).toEqual(['Sửa lỗi đăng nhập']);
    });

    it('says so when a search fails, with nothing to choose, and the next letter asks again', async () => {
      tasks.mockRejectedValueOnce(new Error('offline'));
      create([p()]);
      toEnd();
      type('#s');
      await settle();
      expect(menu.get()).toMatchObject({ open: true, kind: 'task', failed: true, items: [], loading: false });
      // The keys stay the editor's: Enter is a new line.
      expect(press('ArrowDown')).toBe(true);
      expect(menu.get().index).toBe(0);

      type('ử');
      // What was said stays until the next answer: no flicker between letters.
      expect(menu.get().failed).toBe(true);
      await settle();
      expect(tasks).toHaveBeenCalledTimes(2);
      expect(menu.get().failed).toBeFalsy();
      expect(shown()).toEqual(['Sửa lỗi đăng nhập']);
    });

    it('puts that line away with Escape, as it does the list', async () => {
      tasks.mockRejectedValue(new Error('offline'));
      create([p()]);
      toEnd();
      type('#s');
      await settle();
      expect(menu.get().failed).toBe(true);

      // Taken, so that it closes nothing else, a dialog say.
      expect(press('Escape')).toBe(false);
      expect(menu.get().open).toBe(false);
    });

    it('takes that line away once a search finds nothing', async () => {
      tasks.mockRejectedValueOnce(new Error('offline'));
      create([p()]);
      toEnd();
      type('#q');
      await settle();
      expect(menu.get().failed).toBe(true);

      type('q');
      await settle();
      expect(tasks).toHaveBeenCalledTimes(2);
      expect(menu.get().open).toBe(false);
    });

    it('never takes a search a newer one replaced for a failed one', async () => {
      const waiting: { reject: (error: Error) => void }[] = [];
      tasks.mockImplementationOnce(() => new Promise((_resolve, reject) => waiting.push({ reject })));
      create([p()]);
      toEnd();
      type('#s');
      await settle();
      tasks.mockResolvedValue([]);
      type('ử');
      waiting[0]?.reject(new DOMException('Aborted', 'AbortError'));
      await settle();

      expect(menu.get().open).toBe(false);
    });

    it('waits for typing to pause before it asks, once for the whole word', async () => {
      vi.useFakeTimers();
      create([p()], { delay: 200 });
      toEnd();
      type('#s');
      await vi.advanceTimersByTimeAsync(100);
      type('ử');
      await vi.advanceTimersByTimeAsync(100);
      type('a');
      await vi.advanceTimersByTimeAsync(199);
      expect(tasks).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(tasks).toHaveBeenCalledTimes(1);
      expect(tasks.mock.calls[0]?.[0]).toBe('sửa');
      expect(shown()).toEqual(['Sửa lỗi đăng nhập']);
    });

    it('aborts a stale search, and never shows its late answer', async () => {
      const answers: ((items: ReferenceItem[]) => void)[] = [];
      tasks.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
      create([p()]);
      toEnd();
      type('#v');
      await settle();
      const stale = tasks.mock.calls[0]?.[1].signal;
      expect(stale?.aborted).toBe(false);

      type('i');
      await settle();
      expect(stale?.aborted).toBe(true);
      expect(tasks.mock.calls[1]?.[0]).toBe('vi');
      expect(tasks.mock.calls[1]?.[1].signal.aborted).toBe(false);

      answers[0]?.([{ id: 'old', label: 'Câu trả lời cũ' }]);
      await settle();
      expect(menu.get().open).toBe(false);

      answers[1]?.([{ id: 't-3', label: 'Việc tuần này' }]);
      await settle();
      expect(shown()).toEqual(['Việc tuần này']);
    });

    it('keeps what it shows while the next answer is on its way, a pick taking the query as it is then', async () => {
      const answers: ((items: ReferenceItem[]) => void)[] = [];
      tasks.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
      create([p()]);
      toEnd();
      type('#v');
      await settle();
      answers[0]?.([...TASKS.slice(1)]);
      await settle();
      expect(shown()).toEqual(['Viết tài liệu cài đặt', 'Việc tuần này']);

      type('iệ');
      await settle();
      // Asked about "việ", not answered yet: the list stays as it was.
      expect(menu.get()).toMatchObject({ open: true, kind: 'task', loading: false });
      expect(shown()).toEqual(['Viết tài liệu cài đặt', 'Việc tuần này']);

      const second = menu.get().items[1];
      menu.get().select?.(second as NonNullable<typeof second>);
      expect(firstLine()).toEqual([
        { type: 'mention', attrs: { id: 't-3', label: 'Việc tuần này', kind: 'task' } },
        text(' '),
      ]);
    });

    it('takes no pick once a word has been typed past what it shows, and leaves Enter to the editor', async () => {
      const answers: ((items: ReferenceItem[]) => void)[] = [];
      tasks.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
      create([p()]);
      toEnd();
      type('#v');
      await settle();
      answers[0]?.([...TASKS.slice(1)]);
      await settle();
      expect(shown()).toEqual(['Viết tài liệu cài đặt', 'Việc tuần này']);

      // Typed on, fluently, as the next answer is on its way: the list stays, busy.
      type(' is fixed');
      await settle();
      expect(menu.get()).toMatchObject({ open: true, kind: 'task', loading: true, select: null });
      expect(shown()).toEqual(['Viết tài liệu cài đặt', 'Việc tuần này']);
      press('Enter');

      expect(blocks()).toEqual(['paragraph:#v is fixed', 'paragraph:']);
      expect(menu.get().open).toBe(false);
    });

    it('lists only what the host gave that a chip can hold: an id, a label, each id once, eight at most', async () => {
      tasks.mockResolvedValueOnce([
        { id: '', label: 'Không mã' },
        { id: 'x'.repeat(129), label: 'Mã quá dài' },
        { id: 't-1', label: '  ' },
        null,
        { id: ' t-2 ', label: ' Viết tài liệu ', detail: 42 },
        { id: 't-2', label: 'Lặp lại' },
        ...Array.from({ length: 10 }, (_, index) => ({ id: `t-${index + 10}`, label: `Việc ${index + 10}` })),
      ] as unknown as ReferenceItem[]);
      create([p()]);
      toEnd();
      type('#v');
      await settle();

      expect(menu.get().items).toHaveLength(8);
      expect(menu.get().items[0]).toEqual({ id: 't-2', name: 'Viết tài liệu', icon: 'task_alt' });
    });

    it('opens composed text: a keyboard that composes the query, as Telex does', async () => {
      create([p(text('Xem'))]);
      toEnd();
      type(' #');
      compose('v', 'vi', 'vie', 'viê', 'việ', 'việc');
      await settle();

      expect(tasks.mock.calls.at(-1)?.[0]).toBe('việc');
      expect(shown()).toEqual(['Việc tuần này']);
      const first = menu.get().items[0];
      menu.get().select?.(first as NonNullable<typeof first>);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(firstLine()[1]).toEqual({ type: 'mention', attrs: { id: 't-3', label: 'Việc tuần này', kind: 'task' } });
    });
  });

  describe('"[[" for notes', () => {
    it('lists notes as soon as "[[" is typed, and searches what follows', async () => {
      create([p(text('Xem'))]);
      toEnd();
      type(' [[');
      await settle();
      expect(notes.mock.calls[0]?.[0]).toBe('');
      expect(menu.get()).toMatchObject({ open: true, kind: 'note' });
      expect(shown()).toEqual(['Kế hoạch quý', 'Biên bản họp']);

      type('kế hoạch');
      await settle();
      expect(notes.mock.calls.at(-1)?.[0]).toBe('kế hoạch');
      expect(shown()).toEqual(['Kế hoạch quý']);
      expect(tasks).not.toHaveBeenCalled();
    });

    it('says that a search failed only once something was typed after "[["', async () => {
      notes.mockRejectedValue(new Error('offline'));
      create([p()]);
      toEnd();
      type('[[');
      await settle();
      expect(notes).toHaveBeenCalledTimes(1);
      expect(menu.get().open).toBe(false);

      type('K');
      await settle();
      expect(menu.get()).toMatchObject({ open: true, kind: 'note', failed: true });
    });

    it('searches a name typed whole without its closing brackets, and inserts the note', async () => {
      create([p()]);
      toEnd();
      type('[[Biên bản]]');
      await settle();
      expect(notes.mock.calls.at(-1)?.[0]).toBe('Biên bản');

      press('Enter');
      expect(firstLine()).toEqual([
        { type: 'mention', attrs: { id: 'n-2', label: 'Biên bản họp', kind: 'note' } },
        text(' '),
      ]);
    });

    it('opens composed text too', async () => {
      create([p()]);
      toEnd();
      type('[[');
      compose('k', 'ke', 'kê', 'kế');
      await settle();

      expect(notes.mock.calls.at(-1)?.[0]).toBe('kế');
      expect(shown()).toEqual(['Kế hoạch quý']);
    });
  });

  it('has no trigger without a provider for its kind, and one as soon as the host lends it', async () => {
    lent = {};
    create([p()]);
    toEnd();
    type('#s [[k');
    await settle();
    expect(menu.get().open).toBe(false);

    lent = { task: { search: tasks } };
    type(' #s');
    await settle();
    expect(shown()).toEqual(['Sửa lỗi đăng nhập']);
    expect(notes).not.toHaveBeenCalled();
  });

  it('never opens in a section’s title nor in a tab’s, which take no chip', async () => {
    create([
      {
        type: 'details',
        content: [
          { type: 'detailsSummary', content: [text('Việc #s [[k')] },
          { type: 'detailsContent', content: [p(text('Nội dung'))] },
        ],
      },
    ]);
    editor.commands.setTextSelection(2 + 'Việc #s [[k'.length);
    type('ế');
    await settle();
    editor.destroy();

    create([
      {
        type: 'tabs',
        content: [
          { type: 'tab', content: [{ type: 'tabTitle', content: [text('Ngăn #s [[k')] }, p(text('Nội dung'))] },
        ],
      },
    ]);
    editor.commands.setTextSelection(3 + 'Ngăn #s [[k'.length);
    type('ế');
    await settle();

    expect(editor.state.selection.$from.parent.type.name).toBe('tabTitle');
    expect(tasks).not.toHaveBeenCalled();
    expect(notes).not.toHaveBeenCalled();
    expect(menu.get().open).toBe(false);
  });

  it('never opens in code, nor in a read-only editor', async () => {
    create([{ type: 'codeBlock', content: [text('a #s [[k')] }]);
    toEnd();
    await settle();
    editor.destroy();

    create([p(text('a '), text('#s', [{ type: 'code' }]))]);
    toEnd();
    await settle();
    editor.destroy();

    create([p(text('a #s'))], { editable: false });
    toEnd();
    await settle();

    expect(tasks).not.toHaveBeenCalled();
    expect(notes).not.toHaveBeenCalled();
    expect(menu.get().open).toBe(false);
  });
});

describe('referenceQuery and readReferenceItems', () => {
  it('reads "#" as a task only before a character that is neither "#" nor a space', () => {
    expect(referenceQuery('task', '')).toBeNull();
    expect(referenceQuery('task', '#')).toBeNull();
    expect(referenceQuery('task', ' ')).toBeNull();
    expect(referenceQuery('task', 'a b ')).toBe('a b');
    expect(referenceQuery('note', '')).toBe('');
    expect(referenceQuery('note', 'Kế hoạch]]')).toBe('Kế hoạch');
  });

  it('answers nothing for an answer that is not a list', () => {
    expect(readReferenceItems(null)).toEqual([]);
    expect(readReferenceItems({ id: 'a', label: 'b' })).toEqual([]);
  });
});
