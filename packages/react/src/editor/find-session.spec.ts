import { createSchemaExtensions, findAll } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';

import { withChipView } from './chip-view.js';
import { withDetailsToggle } from './details-view.js';
import { Find } from './find.js';
import {
  createFindSession,
  FIND_DELAY_MS,
  FIND_DRAWN,
  type FindQuery,
  type FindSession,
  findMatches,
  selectedText,
} from './find-session.js';
import { withTableView } from './table-view.js';
import { TabsView } from './tabs.js';
import { Y_SYNC } from './y-keys.js';

// The matching is editor-core's: this spy only tells when a block is searched.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, findAll: vi.fn(core.findAll) };
});

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: value, marks });
const p = (...content: (string | JSONContent)[]): JSONContent => ({
  type: 'paragraph',
  content: content.map((part) => (typeof part === 'string' ? text(part) : part)),
});
const mention = (label: string): JSONContent => ({ type: 'mention', attrs: { id: 'u1', label } });
const section = (open: boolean, title: string, ...body: JSONContent[]): JSONContent => ({
  type: 'details',
  attrs: { open },
  content: [
    { type: 'detailsSummary', content: [text(title)] },
    { type: 'detailsContent', content: body },
  ],
});
const tab = (title: string, ...panel: JSONContent[]): JSONContent => ({
  type: 'tab',
  content: [{ type: 'tabTitle', content: [text(title)] }, ...panel],
});
const tabs = (...items: JSONContent[]): JSONContent => ({ type: 'tabs', content: items });
const code = (value: string): JSONContent => ({ type: 'codeBlock', content: [text(value)] });
const table = (...cells: JSONContent[][]): JSONContent => ({
  type: 'table',
  content: [{ type: 'tableRow', content: cells.map((content) => ({ type: 'tableCell', content })) }],
});
const steps = (title: string, ...body: JSONContent[]): JSONContent => ({
  type: 'steps',
  content: [{ type: 'step', content: [{ type: 'stepTitle', content: [text(title)] }, ...body] }],
});
const lineBreak: JSONContent = { type: 'hardBreak' };

const query = (value: string, options: Partial<FindQuery> = {}): FindQuery => ({
  text: value,
  matchCase: false,
  matchAccents: false,
  ...options,
});

describe('find', () => {
  let editor: Editor;
  let session: FindSession;
  let stop: () => void;

  beforeAll(() => {
    // ProseMirror measures the caret; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    stop?.();
    editor?.destroy();
    document.body.replaceChildren();
    vi.mocked(findAll).mockClear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A note's sections, tabs, tables and find, and a find bar's search in it, listened to. */
  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({
          extend: {
            details: (details) => withDetailsToggle(details, () => ({ show: 'Show', hide: 'Hide' })),
            table: (table) => withTableView(table),
          },
        }),
        TabsView.configure({ names: () => ({ tab: 'Tab {{ number }}' }) }),
        Find,
      ],
      content: { type: 'doc', content },
    });
    session = createFindSession(editor, () => ({ top: 0, bottom: 800 }));
    stop = session.subscribe(() => undefined);
  };
  /** The text of each match drawn, the current one in brackets. */
  const drawn = () =>
    [...editor.view.dom.querySelectorAll('.zre-find-match')].map((element) =>
      element.classList.contains('zre-find-match--current') ? `[${element.textContent}]` : element.textContent,
    );
  const found = (value: string, options?: Partial<FindQuery>) =>
    findMatches(editor.state.doc, query(value, options)).map(({ from, to }) => editor.state.doc.textBetween(from, to));
  const selected = () => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);
  /** The whole document replaced, as a collaborator's change comes from Yjs. */
  const replaceDocument = (...content: JSONContent[]) => {
    const { doc } = editor.state;
    const next = doc.type.schema.nodeFromJSON({ type: 'doc', content });
    editor.view.dispatch(editor.state.tr.replace(0, doc.content.size, new Slice(Fragment.from(next.content), 0, 0)));
  };

  it('finds "viet" in "Việt" and "VIỆT", and only as typed once case or accents count', () => {
    create(p('Việt và việt, VIỆT và Viet'));

    expect(found('viet')).toEqual(['Việt', 'việt', 'VIỆT', 'Viet']);
    expect(found('viet', { matchCase: true })).toEqual(['việt']);
    expect(found('viet', { matchAccents: true })).toEqual(['Viet']);
    expect(found('Việt', { matchCase: true, matchAccents: true })).toEqual(['Việt']);
    expect(found('')).toEqual([]);
  });

  it('finds the words of a chip, as the whole chip, and maps a match after it to where it is', () => {
    create(p('Gửi ', mention('Mai Võ'), ' bản Mai sửa'));

    // "Gửi " from 1, the chip at 5, and " bản Mai" from 6.
    expect(findMatches(editor.state.doc, query('mai'))).toEqual([
      { from: 5, to: 6, chip: true },
      { from: 11, to: 14 },
    ]);
    expect(findMatches(editor.state.doc, query('bản mai'))).toEqual([{ from: 7, to: 14 }]);
    expect(found('i  b')).toEqual([]);
  });

  it('takes a match that runs into a chip, or out of one, to the end of it, as the text reads', () => {
    create(p('Gửi ', mention('Mai Võ'), ' xem, rồi ', mention('An')));

    expect(findMatches(editor.state.doc, query('gửi @mai'))).toEqual([{ from: 1, to: 6, chip: true }]);
    expect(findMatches(editor.state.doc, query('võ xem'))).toEqual([{ from: 5, to: 10, chip: true }]);
    expect(findMatches(editor.state.doc, query('vo xem, roi @a'))).toEqual([{ from: 5, to: 17, chip: true }]);
    expect(findMatches(editor.state.doc, query(' xem, rồi '))).toEqual([{ from: 6, to: 16 }]);
  });

  it('finds a chip once, however often its words have what is looked for', () => {
    create(p('na ', mention('Na Na'), ' na'));

    expect(findMatches(editor.state.doc, query('na'))).toEqual([
      { from: 1, to: 3 },
      { from: 4, to: 5, chip: true },
      { from: 6, to: 8 },
    ]);
  });

  it('searches a block again once a chip in it says something else, though the note is the same', () => {
    create(p(mention('Mai')), p('Lan'));
    const { doc } = editor.state;

    expect(findMatches(doc, query('lan'), () => 'Mai')).toEqual([{ from: 4, to: 7 }]);
    expect(findMatches(doc, query('lan'), () => 'Lan')).toEqual([
      { from: 1, to: 2, chip: true },
      { from: 4, to: 7 },
    ]);
    // The second block was searched once: it has no chip, so nothing in it can say anything else.
    expect(findAll).toHaveBeenCalledTimes(3);
  });

  it('reads a chip as it shows now: a day as today has it, a task by its new name', async () => {
    let rename: (states: Record<string, ReferenceState>) => void = () => undefined;
    const states = new Promise<Record<string, ReferenceState>>((resolve) => (rename = resolve));
    const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve: () => states };
    const chip = (kind: string, id: string, label: string): JSONContent => ({
      type: 'mention',
      attrs: { kind, id, label },
    });
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({
          extend: {
            mention: (extension) =>
              withChipView(extension, {
                provider: () => provider,
                locale: () => 'vi',
                words: () => ({
                  noAccess: 'Không có quyền truy cập',
                  done: 'xong',
                  closed: 'đã đóng',
                  overdue: 'Quá hạn',
                }),
                now: () => new Date(2026, 11, 21, 10),
                pressed: () => undefined,
                open: () => undefined,
                canOpen: () => false,
              }),
          },
        }),
        Find,
      ],
      content: {
        type: 'doc',
        content: [p(chip('date', '2026-12-22', 'Thứ 3, 22/12/2026')), p(chip('task', 't1', 'Tên cũ'))],
      },
    });
    session = createFindSession(editor, () => ({ top: 0, bottom: 800 }));
    stop = session.subscribe(() => undefined);
    const count = (value: string) => {
      session.search(query(value));

      return session.get().count;
    };

    expect([count('ngày mai'), count('22/12')]).toEqual([1, 0]);
    expect([count('tên cũ'), count('tên mới')]).toEqual([1, 0]);
    // Drawn on the chip itself, which keeps its own look, and the highlight as it is drawn anew.
    count('tên');
    const task = editor.view.dom.querySelector('.zre-chip--task')!;
    expect(task.classList.contains('zre-find-match')).toBe(true);
    rename({ t1: { access: true, label: 'Tên mới', status: 'done' } });
    await vi.waitFor(() => expect(task.textContent).toContain('Tên mới'));
    expect([...task.classList].sort()).toEqual([
      'mention',
      'zre-chip',
      'zre-chip--done',
      'zre-chip--task',
      'zre-find-match',
      'zre-find-match--current',
    ]);
    // The document is the same one: only what its chip says is new.
    expect([count('tên cũ'), count('tên mới')]).toEqual([0, 1]);
  });

  it('finds in every kind of text block: code, table cells, tab and step titles', () => {
    create(
      code('const hai = 2;'),
      table([p('một hai')], [p('ba')]),
      tabs(tab('hai tab', p('x'))),
      steps('Bước hai', p('y')),
    );

    expect(found('hai')).toEqual(['hai', 'hai', 'hai', 'hai']);
    expect(found('ba')).toEqual(['ba']);
  });

  it('reads a line break as one character no query holds, and maps a match after it to where it is', () => {
    create(p('hai', lineBreak, 'ba hai'));

    expect(found('hai ba')).toEqual([]);
    expect(found('haiba')).toEqual([]);
    expect(found('ba')).toEqual(['ba']);
    expect(findMatches(editor.state.doc, query('ba'))).toEqual([{ from: 5, to: 7 }]);
    expect(found('hai')).toEqual(['hai', 'hai']);
  });

  it('never runs a match from one block into the next', () => {
    create(p('Một hai'), p('ba bốn'));

    expect(found('hai ba')).toEqual([]);
    expect(found('haiba')).toEqual([]);
    expect(found('hai')).toEqual(['hai']);
  });

  it('draws every match and the current one, and takes them away once nothing listens', () => {
    create(p('một, hai, một'), p('một'));
    editor.commands.setTextSelection(4);
    session.restart();
    // Drawn without a transaction, which would run every plugin's appendTransaction.
    const transactions = vi.fn();
    editor.on('transaction', transactions);
    session.search(query('một'));

    // From the caret on: the second one is current.
    expect(session.get()).toMatchObject({ count: 3, current: 1 });
    expect(drawn()).toEqual(['một', '[một]', 'một']);
    expect(transactions).not.toHaveBeenCalled();

    stop();
    expect(drawn()).toEqual([]);
    stop = session.subscribe(() => undefined);
    expect(drawn()).toEqual(['một', '[một]', 'một']);
  });

  it("draws anew only the highlights that differ: two as Next goes on, a block's as it changes", () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    create(p('hai ba hai'), p('bốn hai'), p('năm'));
    editor.commands.setTextSelection(1);
    session.restart();
    session.search(query('hai'));
    expect(drawn()).toEqual(['[hai]', 'hai', 'hai']);
    // Sets built with something in them: the other plugins here build only empty ones.
    const sets = vi.spyOn(DecorationSet, 'create');
    const built = () => sets.mock.calls.filter(([, decorations]) => decorations.length > 0);
    const highlighted = vi.spyOn(Decoration, 'inline');

    // The current match's own highlight moves: one made for each step, and no set built anew.
    session.next();
    session.next();
    expect(drawn()).toEqual(['hai', 'hai', '[hai]']);
    expect(highlighted).toHaveBeenCalledTimes(2);
    expect(built()).toEqual([]);

    // Typed in the last block: its one match drawn, the others kept as they were.
    highlighted.mockClear();
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' hai');
    vi.advanceTimersByTime(FIND_DELAY_MS);
    expect(drawn()).toEqual(['hai', 'hai', '[hai]', 'hai']);
    expect(highlighted).toHaveBeenCalledTimes(1);
    expect(built()).toEqual([]);
  });

  it(`highlights at most ${FIND_DRAWN} matches, around the current one, and still counts them all`, () => {
    const line = Array.from({ length: 100 }, () => 'a').join(' ');
    create(...Array.from({ length: FIND_DRAWN / 100 + 1 }, () => p(line)));
    const all = FIND_DRAWN + 100;
    editor.commands.setTextSelection(1);
    session.restart();
    session.search(query('a'));
    expect(session.get()).toMatchObject({ count: all, current: 0 });
    expect(drawn()).toHaveLength(FIND_DRAWN);
    expect(drawn()[0]).toBe('[a]');

    // Round to the last one: the highlights move on with it.
    session.previous();
    expect(session.get()).toMatchObject({ count: all, current: all - 1 });
    expect(drawn()).toHaveLength(FIND_DRAWN);
    expect(drawn()[FIND_DRAWN - 1]).toBe('[a]');
    session.next();
    expect(session.get().current).toBe(0);
    expect(drawn()).toHaveLength(FIND_DRAWN);
    expect(drawn()[0]).toBe('[a]');

    // Well inside them, Next moves only the current match's highlight, as with fewer matches.
    editor.commands.setTextSelection(findMatches(editor.state.doc, query('a'))[300]!.from);
    session.restart();
    expect(session.get().current).toBe(300);
    const highlighted = vi.spyOn(Decoration, 'inline');
    session.next();
    expect(session.get().current).toBe(301);
    expect(highlighted).toHaveBeenCalledTimes(1);
  });

  it('goes to the next match and the one before, round from the last to the first', () => {
    create(p('a1 a2 a3'));
    editor.commands.setTextSelection(1);
    session.restart();
    session.search(query('a'));
    expect(session.get().current).toBe(0);

    session.next();
    expect(session.get().current).toBe(1);
    expect(editor.state.selection.from).toBe(4);
    expect(selected()).toBe('a');
    session.next();
    session.next();
    expect(session.get().current).toBe(0);
    session.previous();
    expect(session.get().current).toBe(2);
    expect(drawn()).toEqual(['a', 'a', '[a]']);
  });

  it('keeps the current match through changes made elsewhere, found again at most every FIND_DELAY_MS', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    create(p('một hai'), p('hai ba hai'));
    editor.commands.setTextSelection(9);
    session.restart();
    session.search(query('hai'));
    // From the caret on: the second one, at the start of the second block.
    expect(session.get()).toMatchObject({ count: 3, current: 1 });
    expect(session.current()).toEqual({ from: 10, to: 13 });
    const searched = vi.mocked(findAll).mock.calls.length;

    // Typed before it, twice: it moves with the text, its highlight at once.
    editor.commands.insertContentAt(1, 'X');
    editor.commands.insertContentAt(1, 'Y');
    expect(drawn()).toEqual(['hai', '[hai]', 'hai']);
    vi.advanceTimersByTime(FIND_DELAY_MS - 1);
    expect(vi.mocked(findAll).mock.calls.length).toBe(searched);
    vi.advanceTimersByTime(1);
    // One search for both changes, of the one block that changed.
    expect(vi.mocked(findAll).mock.calls.length).toBe(searched + 1);
    expect(session.get()).toMatchObject({ count: 3, current: 1 });
    expect(session.current()).toEqual({ from: 12, to: 15 });

    // Deleted before it: back with the text, past where it was.
    editor.commands.deleteRange({ from: 1, to: 7 });
    vi.advanceTimersByTime(FIND_DELAY_MS);
    expect(session.get()).toMatchObject({ count: 3, current: 1 });
    expect(session.current()).toEqual({ from: 6, to: 9 });

    // A collaborator's change comes as the whole document replaced: one
    // before it moves it all the same, and one after it leaves it in place.
    replaceDocument(p('một hai'), p('hai ba hai'));
    vi.advanceTimersByTime(FIND_DELAY_MS);
    expect(session.get()).toMatchObject({ count: 3, current: 1 });
    expect(session.current()).toEqual({ from: 10, to: 13 });
    replaceDocument(p('một hai'), p('hai ba hai bốn hai'));
    vi.advanceTimersByTime(FIND_DELAY_MS);
    expect(session.get()).toMatchObject({ count: 4, current: 1 });
    expect(session.current()).toEqual({ from: 10, to: 13 });

    // Still the one that could be seen: Next goes on from it.
    session.next();
    expect(session.get().current).toBe(2);
  });

  it("draws a collaborator's change at once: the block it replaced keeps its highlights", () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    create(p('một hai'), p('hai ba hai'));
    editor.commands.setTextSelection(1);
    session.restart();
    session.search(query('hai'));
    expect(drawn()).toEqual(['[hai]', 'hai', 'hai']);

    // As y-tiptap applies a collaborator's typing: the block they typed in replaced whole.
    const { doc } = editor.state;
    const block = doc.type.schema.nodeFromJSON(p('hai ba hai bốn hai'));
    const from = doc.child(0).nodeSize;
    editor.view.dispatch(
      editor.state.tr.replaceWith(from, from + doc.child(1).nodeSize, block).setMeta(Y_SYNC, { isChangeOrigin: true }),
    );
    // Not a moment later, which would blink at each of their changes.
    expect(drawn()).toEqual(['[hai]', 'hai', 'hai', 'hai']);
    expect(session.get()).toMatchObject({ count: 4, current: 0 });
  });

  it('makes the next match current once the current one is gone, which closing selects only once seen', () => {
    create(p('hai ba hai'));
    editor.commands.setTextSelection(1);
    session.restart();
    session.search(query('hai'));
    expect(session.current()).toEqual({ from: 1, to: 4 });

    editor.commands.deleteRange({ from: 1, to: 4 });
    expect(session.current()).toEqual({ from: 5, to: 8 });
    expect(session.get()).toMatchObject({ count: 1, current: 0 });

    // Never gone to, nor shown: the bar closes with the caret where it is.
    editor.commands.setTextSelection(2);
    session.finish();
    expect(editor.state.selection.from).toBe(2);
    expect(editor.state.selection.empty).toBe(true);
  });

  it('finds again while a keyboard composes a word in the text, and draws once the word is done', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    create(p('hai'));
    session.search(query('hai'));
    const composing = vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
    editor.commands.insertContentAt(4, ' hai');
    vi.advanceTimersByTime(FIND_DELAY_MS);
    // Counted, but not drawn: a highlight drawn under the word would break it.
    expect(session.get().count).toBe(2);
    expect(drawn()).toEqual(['[hai]']);

    composing.mockReturnValue(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'));
    // Once the editor has read the word in.
    expect(drawn()).toEqual(['[hai]']);
    vi.advanceTimersByTime(FIND_DELAY_MS);
    expect(drawn()).toEqual(['[hai]', 'hai']);
  });

  it('goes to a match where it is now while a keyboard composes a word in the text', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    create(p('hai ba hai'));
    editor.commands.setTextSelection(1);
    session.restart();
    session.search(query('hai'));
    const composing = vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
    // Typed at the start, mid-word, a moment before: no search has run since.
    editor.commands.insertContentAt(1, 'xx');

    session.next();
    expect(selected()).toBe('hai');
    expect(editor.state.selection.from).toBe(10);
    expect(session.get()).toMatchObject({ count: 2, current: 1 });
    // The highlights wait for the word: they moved with the text meanwhile.
    expect(drawn()).toEqual(['[hai]', 'hai']);
    composing.mockReturnValue(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'));
    vi.advanceTimersByTime(FIND_DELAY_MS);
    expect(drawn()).toEqual(['hai', '[hai]']);
  });

  it('opens a closed section to go to a match in it: stored, as a press on its toggle is, but no step of Undo', () => {
    create(p('Mở đầu'), section(false, 'Tiêu đề', p('Chỉ hiện khi mở')), p('Hiện ra sau'));
    session.search(query('hiện'));
    // Found, not revealed: a search only shows what can already be seen.
    expect(session.get()).toMatchObject({ count: 2, current: 0 });
    expect(editor.state.doc.child(1).attrs['open']).toBe(false);

    // Never seen, so Next goes to it, not past it.
    session.next();
    expect(session.get().current).toBe(0);
    expect(editor.state.doc.child(1).attrs['open']).toBe(true);
    expect(selected()).toBe('hiện');
    expect(editor.view.dom.querySelector('.zre-details__toggle')?.getAttribute('aria-expanded')).toBe('true');
    editor.commands.undo();
    expect(editor.state.doc.child(1).attrs['open']).toBe(true);
  });

  it('opens a closed section on this screen only in a note that takes no edits', () => {
    create(p('Mở đầu'), section(false, 'Tiêu đề', p('Chỉ hiện khi mở')));
    editor.setEditable(false);
    session.search(query('hiện'));

    session.next();
    expect(selected()).toBe('hiện');
    expect(editor.view.dom.querySelector('.zre-details__toggle')?.getAttribute('aria-expanded')).toBe('true');
    expect(editor.state.doc.child(1).attrs['open']).toBe(false);
  });

  it('shows the tab a match is in, and a match in a tab title where it is', () => {
    create(tabs(tab('npm', p('npm install')), tab('pnpm', p('pnpm add'))));
    const active = () => editor.view.dom.querySelector('.zre-tab--active')?.textContent;
    expect(active()).toBe('npmnpm install');

    // Only in the tab not shown: found, and neither shown nor selected as the bar closes.
    const caret = editor.state.selection.from;
    session.search(query('add'));
    expect(session.get()).toMatchObject({ count: 1, current: 0 });
    session.finish();
    expect(active()).toBe('npmnpm install');
    expect(editor.state.selection.from).toBe(caret);

    session.search(query('pnpm'));
    // The second tab's title, which shows beside the first tab's panel.
    expect(session.get()).toMatchObject({ count: 2, current: 0 });
    expect(active()).toBe('npmnpm install');

    session.next();
    expect(selected()).toBe('pnpm');
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(active()).toBe('pnpmpnpm add');
  });

  it("scrolls a match's slide into its carousel's view, if the carousel was swiped away from it", () => {
    create(p('Mở đầu'), { type: 'carousel', content: [p('Một'), p('Hai hai')] });
    // The strip shows its first slide whole, and the second one only once scrolled to.
    const strip = editor.view.dom.querySelector<HTMLElement>('div[data-type="carousel"]')!;
    const [first, second] = [...strip.children];
    Object.defineProperty(strip, 'clientWidth', { value: 300 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const at = (left: number) => new DOMRect(left - strip.scrollLeft, 0, 300, 100);

      return this === strip
        ? new DOMRect(0, 0, 300, 100)
        : this === first
          ? at(0)
          : this === second
            ? at(308)
            : new DOMRect();
    });

    session.search(query('hai'));
    // Found, not shown: Next goes to it, not past it, and shows it.
    expect(session.get()).toMatchObject({ count: 2, current: 0 });
    expect(strip.scrollLeft).toBe(0);
    session.next();
    expect(selected()).toBe('Hai');
    expect(strip.scrollLeft).toBe(308);
  });

  it("leaves a carousel's strip where it snaps to the match's slide, with no room made beside the match", () => {
    create(p('Mở đầu'), { type: 'carousel', content: [p('Một'), p('Hai hai')] });
    // The strip scrolls sideways and snaps to its slides: it shows 300px of
    // its 608px, its second slide 308px in.
    const strip = editor.view.dom.querySelector<HTMLElement>('div[data-type="carousel"]')!;
    const [first, second] = [...strip.children];
    strip.style.overflowX = 'auto';
    strip.style.scrollSnapType = 'x mandatory';
    Object.defineProperty(strip, 'clientWidth', { value: 300 });
    Object.defineProperty(strip, 'scrollWidth', { value: 608 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const at = (left: number) => new DOMRect(left - strip.scrollLeft, 0, 300, 100);

      return this === strip
        ? new DOMRect(0, 0, 300, 100)
        : this === first
          ? at(0)
          : this === second
            ? at(308)
            : new DOMRect();
    });
    // The match at its slide's start, each of its characters 10px wide.
    const [match] = findMatches(editor.state.doc, query('hai'));
    vi.spyOn(editor.view, 'coordsAtPos').mockImplementation((pos) => {
      const left = 308 + (pos - match!.from) * 10 - strip.scrollLeft;

      return { top: 20, bottom: 40, left, right: left };
    });

    session.search(query('hai'));
    session.next();
    // Its slide shown whole: room made beside the match would leave the
    // strip between two slides, to snap back to one of them.
    expect(selected()).toBe('Hai');
    expect(strip.scrollLeft).toBe(308);
    expect(session.reveal()).toBe(false);
  });

  it('scrolls a match into the part of a box that shows, where the box ends above the screen', () => {
    create(p('Mở đầu'), p('Hai'));
    // A dialog's body: it scrolls, and shows 300px of its content from 100px down the screen.
    const box = document.body.appendChild(document.createElement('div'));
    box.style.overflowY = 'auto';
    Object.defineProperty(box, 'clientHeight', { value: 300 });
    Object.defineProperty(box, 'scrollHeight', { value: 2000 });
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 500, 300));
    box.appendChild(editor.view.dom.parentElement!);
    // The match, 600px into it: below what it shows, above the screen's bottom (800px).
    vi.spyOn(editor.view, 'coordsAtPos').mockImplementation(() => {
      const top = 600 - box.scrollTop;

      return { top, bottom: top + 20, left: 0, right: 0 };
    });

    session.search(query('hai'));
    // Up into the box's view, with room below it.
    expect(box.scrollTop).toBe(244);
    box.scrollTop = 0;
    session.next();
    expect(box.scrollTop).toBe(244);
  });

  it("scrolls the page for what a box can't show: from where the box left the match, up to a box below the screen", () => {
    create(p('Mở đầu'), p('Hai'));
    // The page, as a browser scrolls it: jsdom has none.
    const page = { scrollTop: 0 };
    Object.defineProperty(document, 'scrollingElement', { value: page, configurable: true });
    try {
      // A box that scrolls and shows 300px of its content, `boxTop` down the page.
      const box = document.body.appendChild(document.createElement('div'));
      box.style.overflowY = 'auto';
      Object.defineProperty(box, 'clientHeight', { value: 300 });
      Object.defineProperty(box, 'scrollHeight', { value: 2000 });
      let boxTop = 100;
      vi.spyOn(box, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, boxTop - page.scrollTop, 500, 300),
      );
      box.appendChild(editor.view.dom.parentElement!);
      // The match, `into` its content.
      let into = 900;
      vi.spyOn(editor.view, 'coordsAtPos').mockImplementation(() => {
        const top = boxTop + into - box.scrollTop - page.scrollTop;

        return { top, bottom: top + 20, left: 0, right: 0 };
      });

      // Below what the box shows, which is on the screen: into its view, and the page stays.
      session.search(query('hai'));
      expect([box.scrollTop, page.scrollTop]).toEqual([644, 0]);

      // The box below the screen (800px): the match where the box shows it, and the page up to the box.
      box.scrollTop = 0;
      boxTop = 900;
      into = 100;
      session.next();
      expect([box.scrollTop, page.scrollTop]).toEqual([0, 244]);
    } finally {
      Reflect.deleteProperty(document, 'scrollingElement');
    }
  });

  /**
   * A table wider than the screen: its wrapper scrolls sideways and shows
   * 300px of its 800px, 100px down the screen. The match is 600px into it,
   * each of its characters `width` wide.
   */
  const wideTable = (width: number) => {
    create(p('Mở đầu'), table([p('Một')], [p('Hai')]));
    const wrapper = editor.view.dom.querySelector<HTMLElement>('.tableWrapper')!;
    wrapper.style.overflowX = 'auto';
    Object.defineProperty(wrapper, 'clientWidth', { value: 300 });
    Object.defineProperty(wrapper, 'scrollWidth', { value: 800 });
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 300, 60));
    const [match] = findMatches(editor.state.doc, query('hai'));
    vi.spyOn(editor.view, 'coordsAtPos').mockImplementation((pos) => {
      const left = 600 + (pos - match!.from) * width - wrapper.scrollLeft;

      return { top: 120, bottom: 140, left, right: left };
    });

    return wrapper;
  };

  it("scrolls a match sideways into a wide table's view, and has Replace show it again once scrolled away", () => {
    const wrapper = wideTable(10);

    // Found: all of it in the table's view, with room beside it.
    session.search(query('hai'));
    expect(wrapper.scrollLeft).toBe(354);
    expect(session.reveal()).toBe(false);

    // The table swiped back: the match was gone to, but is not shown, so
    // Replace's press only shows it again; the next one replaces it.
    wrapper.scrollLeft = 0;
    expect(session.reveal()).toBe(true);
    expect(selected()).toBe('Hai');
    expect(wrapper.scrollLeft).toBe(354);
    expect(session.reveal()).toBe(false);

    wrapper.scrollLeft = 0;
    session.next();
    expect(wrapper.scrollLeft).toBe(354);
  });

  it('shows the start of a match wider than its table, which then counts as shown', () => {
    const wrapper = wideTable(120);

    // 360px of it in 300px: its start at the table's left edge.
    session.search(query('hai'));
    expect(wrapper.scrollLeft).toBe(600);
    expect(session.reveal()).toBe(false);
    wrapper.scrollLeft = 0;
    session.next();
    expect(wrapper.scrollLeft).toBe(600);
    expect(session.reveal()).toBe(false);
  });

  /**
   * A box that scrolls smoothly, as a browser scrolls one with
   * `scroll-behavior: smooth`: set, it only starts to move, so read back at
   * once it has not moved yet. Set while it scrolls at once, it moves.
   */
  const smoothBox = () => {
    const box = document.body.appendChild(document.createElement('div'));
    box.style.scrollBehavior = 'smooth';
    let position = 0;
    Object.defineProperty(box, 'scrollTop', {
      get: () => position,
      set: (value: number) => {
        if (getComputedStyle(box).scrollBehavior !== 'smooth') {
          position = value;
        }
      },
    });

    return box;
  };

  it('scrolls at once where a box and the page scroll smoothly, so the page moves only for what the box cannot show', () => {
    create(p('Mở đầu'), p('Hai'));
    const page = smoothBox();
    Object.defineProperty(document, 'scrollingElement', { value: page, configurable: true });
    try {
      // A dialog's body, 300px of it shown, `boxTop` down the page; the match `into` its content.
      const box = smoothBox();
      box.style.overflowY = 'auto';
      Object.defineProperty(box, 'clientHeight', { value: 300 });
      Object.defineProperty(box, 'scrollHeight', { value: 3000 });
      let boxTop = 100;
      vi.spyOn(box, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, boxTop - page.scrollTop, 500, 300),
      );
      box.appendChild(editor.view.dom.parentElement!);
      let into = 1400;
      vi.spyOn(editor.view, 'coordsAtPos').mockImplementation(() => {
        const top = boxTop + into - box.scrollTop - page.scrollTop;

        return { top, bottom: top + 20, left: 0, right: 0 };
      });

      // Far below what the box shows: the box scrolls to it, and the page stays.
      session.search(query('hai'));
      expect([box.scrollTop, page.scrollTop]).toEqual([1144, 0]);

      // The box below the screen: the page scrolls up to it.
      boxTop = 900;
      into = 1244;
      session.next();
      expect([box.scrollTop, page.scrollTop]).toEqual([1144, 244]);
      // Both scroll smoothly again for everything else.
      expect([box.getAttribute('style'), page.getAttribute('style')]).toEqual([
        'scroll-behavior: smooth; overflow-y: auto;',
        'scroll-behavior: smooth;',
      ]);
    } finally {
      Reflect.deleteProperty(document, 'scrollingElement');
    }
  });

  it('selects the current match as the bar closes, if it was gone to or could be seen', () => {
    create(p('một'), section(false, 'Mục', p('một')));
    editor.commands.setTextSelection(4);
    session.restart();
    session.search(query('một'));
    // From the caret on, the current one is in the closed section: never gone to.
    expect(session.get().current).toBe(1);
    session.finish();
    expect(editor.state.selection.from).toBe(4);
    expect(editor.state.doc.child(1).attrs['open']).toBe(false);

    session.previous();
    editor.commands.setTextSelection(4);
    session.finish();
    expect(selected()).toBe('một');
    expect(editor.state.selection.from).toBe(1);
  });

  it("looks for the selection's text: in one block, with no mention in it", () => {
    create(p('Một ', mention('An'), ' hai'), p('ba'));
    const select = (from: number, to: number) =>
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));

    select(1, 4);
    expect(selectedText(editor.state)).toBe('Một');
    select(1, 7);
    expect(selectedText(editor.state)).toBeNull();
    select(8, 12);
    expect(selectedText(editor.state)).toBeNull();
    select(2, 2);
    expect(selectedText(editor.state)).toBeNull();
  });
});
