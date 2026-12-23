import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import type { MentionCandidate, MentionSource } from '../rich-editor.models.js';

import { createMentionSuggestion } from './mention-suggestion.js';
import { createSuggestionMenu, loadSuggestionList, markSuggestionListDrawn } from './suggestion-menu.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

/** Lets the suggestion's view update, its search and the list's writes run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// A Monday: tomorrow is Tuesday 22 December 2026.
const MONDAY = new Date(2026, 11, 21, 9, 30);

const PEOPLE: MentionCandidate[] = [
  { id: 'mai', name: 'Mai Võ', avatar: 'https://example.com/mai.png' },
  { id: 'an', name: 'An Trần' },
];

describe('the "@" list', () => {
  let editor: Editor;
  let menu: ReturnType<typeof createSuggestionMenu>;
  let people: MentionSource | undefined;
  let locale: string | null;

  beforeAll(async () => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
    // "@" reads days with the list's chunk: in before the first "@", as an editor's first focus brings it.
    await loadSuggestionList();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(MONDAY);
    people = { initialData: PEOPLE };
    locale = 'vi';
  });

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  const create = (content: JSONContent[], options: { days?: boolean } = {}) => {
    menu = createSuggestionMenu();
    // The keys are a list's only while an editor draws it, as its root marks: this menu's, from the start.
    markSuggestionListDrawn(menu, true);
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions(),
        createMentionSuggestion({
          getResource: () => people,
          ...(options.days === false ? {} : { dates: () => (locale ? { locale } : null) }),
          menu,
        }),
      ],
      content: { type: 'doc', content },
    });
  };
  const toEnd = () => editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  const type = (value: string) => editor.view.dispatch(editor.state.tr.insertText(value));
  const press = (key: string) =>
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const shown = () => menu.get().items.map((item) => item.name);
  const firstLine = () => editor.getJSON().content?.[0]?.content ?? [];

  it.each(['m', 'mai', 'th', 't6', 'hôm nay'])('never lists a day for words: "@%s"', async (words) => {
    // Each of them reads as a day in Vietnamese, "m" as three.
    create([p(text('Hỏi'))]);
    toEnd();
    type(` @${words}`);
    await settle();

    expect(menu.get().items.filter((item) => item.icon === 'event')).toEqual([]);
    expect(menu.get().open).toBe(words.startsWith('m'));
  });

  it('says who somebody is where the host does: oneself, or which of two of one name', async () => {
    people = {
      initialData: [
        { id: 'me', name: 'Lan Vũ', detail: 'Bạn', aliases: ['tôi'] },
        { id: 'mai', name: 'Mai Võ', avatar: 'https://example.com/mai.png' },
      ],
    };
    create([p(text('Hỏi'))]);
    toEnd();
    type(' @');
    await settle();
    expect(menu.get().items).toEqual([
      { id: 'me', name: 'Lan Vũ', detail: 'Bạn' },
      { id: 'mai', name: 'Mai Võ', avatar: 'https://example.com/mai.png' },
    ]);

    type('tôi');
    await settle();
    expect(shown()).toEqual(['Lan Vũ']);
    press('Enter');
    expect(firstLine()[1]).toEqual({ type: 'mention', attrs: { id: 'me', label: 'Lan Vũ', kind: 'user' } });
  });

  it("stores a day with its year in the editor's language, whatever it reads as today", async () => {
    create([p(text('Hạn'))]);
    toEnd();
    type(' @22/12');
    await settle();
    expect(menu.get().items).toEqual([
      { id: 'date:2026-12-22', name: 'Ngày mai', icon: 'event', detail: 'Thứ 3, 22/12/2026' },
    ]);
    press('Enter');

    expect(firstLine()).toEqual([
      text('Hạn '),
      { type: 'mention', attrs: { id: '2026-12-22', label: 'Thứ 3, 22/12/2026', kind: 'date' } },
      text(' '),
    ]);
    editor.destroy();

    locale = 'en';
    create([p(text('Due'))]);
    toEnd();
    type(' @22 dec');
    await settle();
    expect(shown()).toEqual(['Tomorrow']);
    press('Enter');
    expect(firstLine()[1]).toEqual({
      type: 'mention',
      attrs: { id: '2026-12-22', label: 'Tue 22 Dec 2026', kind: 'date' },
    });
  });

  it('still inserts a person as before', async () => {
    create([p(text('Hỏi'))]);
    toEnd();
    type(' @an');
    await settle();
    press('Enter');

    expect(firstLine()).toEqual([
      text('Hỏi '),
      { type: 'mention', attrs: { id: 'an', label: 'An Trần', kind: 'user' } },
      text(' '),
    ]);
  });

  it('shows the day even when people fill the list', async () => {
    people = {
      initialData: Array.from({ length: 12 }, (_, index) => ({ id: `team-${index}`, name: `25/12 đội ${index}` })),
    };
    create([p()]);
    toEnd();
    type('@25/12');
    await settle();
    expect(shown()).toHaveLength(8);
    expect(shown().slice(0, 7)).toEqual(Array.from({ length: 7 }, (_, index) => `25/12 đội ${index}`));
    expect(shown()[7]).toBe('Thứ 6, 25/12');
  });

  it('lists a day where the host lends no people, and still where its search fails', async () => {
    people = undefined;
    create([p()]);
    toEnd();
    type('@22/12');
    await settle();
    expect(shown()).toEqual(['Ngày mai']);
    editor.destroy();

    people = { fetcher: () => Promise.reject(new Error('offline')) };
    create([p()]);
    toEnd();
    type('@22/12');
    await settle();
    expect(shown()).toEqual(['Ngày mai']);
  });

  it('lists people only where the surface offers no days', async () => {
    create([p()], { days: false });
    toEnd();
    type('@22/12');
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    locale = null;
    people = undefined;
    create([p()]);
    toEnd();
    type('@22/12');
    await settle();
    expect(menu.get().open).toBe(false);
  });

  it('never opens where no chip may go: code, a section’s title, a tab’s title', async () => {
    create([{ type: 'codeBlock', attrs: { language: 'python' }, content: [text('y = a @ m')] }]);
    toEnd();
    type('a');
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    create([
      {
        type: 'details',
        content: [
          { type: 'detailsSummary', content: [text('Họp @ma')] },
          { type: 'detailsContent', content: [p(text('Nội dung'))] },
        ],
      },
    ]);
    editor.commands.setTextSelection(2 + 'Họp @ma'.length);
    type('i');
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    create([
      {
        type: 'tabs',
        content: [{ type: 'tab', content: [{ type: 'tabTitle', content: [text('Ngăn @ma')] }, p(text('Nội dung'))] }],
      },
    ]);
    editor.commands.setTextSelection(3 + 'Ngăn @ma'.length);
    type('i');
    await settle();

    expect(editor.state.selection.$from.parent.type.name).toBe('tabTitle');
    expect(menu.get().open).toBe(false);
    expect(editor.state.doc.firstChild?.childCount).toBe(1);
  });

  it('puts nothing in from a list still open once the editor takes no edits', async () => {
    create([p(text('Hỏi'))]);
    toEnd();
    type(' @mai');
    await settle();
    expect(shown()).toEqual(['Mai Võ']);

    editor.setEditable(false);
    const [mai] = menu.get().items;
    menu.get().select?.(mai as NonNullable<typeof mai>);

    expect(firstLine()).toEqual([text('Hỏi @mai')]);
  });

  it('opens composed text: "@" and a name a keyboard composes', async () => {
    create([p(text('Hỏi'))]);
    toEnd();
    type(' @');
    const dom = editor.view.dom;
    dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    expect(editor.view.composing).toBe(true);
    const from = editor.state.selection.from;
    let length = 0;
    for (const step of ['m', 'ma', 'mai']) {
      editor.view.dispatch(editor.state.tr.insertText(step, from, from + length));
      length = step.length;
      dom.dispatchEvent(new CompositionEvent('compositionupdate', { data: step }));
    }
    dom.dispatchEvent(new CompositionEvent('compositionend', { data: 'mai' }));
    await settle();

    expect(shown()).toEqual(['Mai Võ']);
  });
});
