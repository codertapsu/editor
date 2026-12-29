import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { Mock } from 'vitest';

import type { ReferenceState } from '../models/reference-state.model.js';

import { ALONE_FOR } from './chip-pictures.js';
import { withChipView } from './chip-view.js';

/** Its address is another in each test: one that did not load is known to for the whole page. */
let PLAN = { src: '', width: 1600, height: 900 };
let run = 0;
const TALL = { src: '/files/tall/inline', width: 300, height: 600 };

const drawing = (id: string, label = `Stored ${id}`): JSONContent => ({
  type: 'mention',
  attrs: { kind: 'drawing', id, label },
});
const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

describe('a chip alone on its line, whose target has a picture', () => {
  let editor: Editor;
  let states: Record<string, ReferenceState>;
  let resolve: Mock<(ids: readonly string[]) => Promise<Record<string, ReferenceState>>>;
  let pressed: Mock<() => void>;
  let opened: Mock<(reference: { kind: string; id: string }) => void>;
  let errors: Mock<typeof console.error>;
  /** The addresses pictures were loaded from, in turn; those in `lost` do not load. */
  let asked: string[];
  let lost: Set<string>;

  /** Lets the code load, the questions go out and the answers come back. */
  const settle = async (ms = 0) => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  };
  const open = async (content: JSONContent[], editable = true) => {
    const provider = { search: () => Promise.resolve([]), resolve };
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({
        extend: {
          mention: (mention) =>
            withChipView(mention, {
              provider: (kind) => (kind === 'drawing' ? provider : undefined),
              locale: () => 'en',
              words: () => ({ noAccess: 'No access', done: 'done', closed: 'closed', overdue: 'Overdue' }),
              pressed,
              open: opened,
              canOpen: () => true,
            }),
        },
      }),
      content: { type: 'doc', content },
      editable,
    });
    await settle();
  };
  const paragraphs = () => [...editor.view.dom.querySelectorAll('p')];
  /** The picture under a paragraph: it shows on a line that has room for it. */
  const picture = (nth = 0) =>
    paragraphs()[nth]?.querySelector<HTMLElement>('.zre-picture-line > .zre-chip > .zre-chip__picture') ?? null;
  /** Each paragraph's words, and the address of the picture under it. */
  const lines = () =>
    paragraphs().map(
      (line, nth) =>
        [line.textContent, picture(nth)?.style.backgroundImage.replace(/^url\("?(.*?)"?\)$/, '$1') ?? null] as const,
    );
  const rooms = () => paragraphs().map((line) => [line.className, line.getAttribute('style')]);
  const caretAt = (pos: number) =>
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 29, 9) });
    PLAN = { ...PLAN, src: `https://cdn.example/plan-${(run += 1)}.png` };
    states = {
      plan: { access: true, label: 'Sơ đồ bàn', picture: PLAN },
      tall: { access: true, picture: TALL },
      none: { access: true },
      secret: { access: false },
    };
    resolve = vi.fn(async (ids) => Object.fromEntries(ids.flatMap((id) => (states[id] ? [[id, states[id]]] : []))));
    pressed = vi.fn();
    opened = vi.fn();
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    asked = [];
    lost = new Set();
    vi.stubGlobal(
      'Image',
      class {
        public referrerPolicy = '';
        public onload: () => void = () => undefined;
        public onerror: () => void = () => undefined;
        public set src(src: string) {
          asked.push(`${src} ${this.referrerPolicy}`);
          queueMicrotask(() => (lost.has(src) ? this.onerror() : this.onload()));
        }
      },
    );
  });
  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('has it under the line, in the chip, and nothing of it in the document', async () => {
    const content = [p(drawing('plan'), text(' ')), p(drawing('tall')), p(drawing('none')), p(drawing('secret'))];
    await open(content);

    expect(lines().slice(0, 4)).toEqual([
      ['Sơ đồ bàn ', PLAN.src],
      ['Stored tall', TALL.src],
      ['Stored none', null],
      ['No access', null],
    ]);
    expect(rooms().slice(0, 3)).toEqual([
      ['zre-picture-line', `--zdoc-picture-width: 1600px; --zdoc-picture-ratio: ${1600 / 900};`],
      ['zre-picture-line', '--zdoc-picture-width: 300px; --zdoc-picture-ratio: 0.5;'],
      ['', null],
    ]);
    expect(asked).toEqual([`${PLAN.src} no-referrer`, `${TALL.src} no-referrer`]);
    // An island: no caret goes in, and the chip is the one it was.
    expect(picture()?.closest('[contenteditable="false"]')?.getAttribute('data-mention-id')).toBe('plan');
    expect(editor.getJSON().content?.slice(0, 4)).toMatchObject(content);
    expect(editor.getHTML()).not.toMatch(/img|picture/);
    expect(editor.getText()).not.toContain('cdn.example');
  });

  it('is only its name in a sentence, beside another, in a heading, a list, a to-do and a table', async () => {
    const cell = (...content: JSONContent[]) => ({ type: 'tableCell', content });
    await open([
      p(text('See '), drawing('plan')),
      p(drawing('plan'), text(' for tonight')),
      p(drawing('plan'), text(' '), drawing('plan')),
      p(drawing('plan'), { type: 'hardBreak' }),
      { type: 'heading', attrs: { level: 2 }, content: [drawing('plan')] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(drawing('plan'))] }] },
      { type: 'taskList', content: [{ type: 'taskItem', content: [p(drawing('plan'))] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [cell(p(drawing('plan')))] }] },
    ]);

    expect(editor.view.dom.querySelectorAll('.zre-chip')).toHaveLength(9);
    expect(editor.view.dom.querySelector('.zre-chip__picture, .zre-picture-line')).toBeNull();
    expect(asked).toEqual([]);
  });

  it('has it in a quote and a callout too, on the side its line is on', async () => {
    const aligned = (textAlign: string) => ({ ...p(drawing('plan')), attrs: { textAlign } });
    await open([
      { type: 'blockquote', content: [aligned('center')] },
      { type: 'callout', content: [p(text('Tonight')), aligned('right')] },
      aligned('justify'),
    ]);

    expect(rooms().map(([name]) => name)).toEqual([
      'zre-picture-line zre-picture-line--center',
      '',
      'zre-picture-line zre-picture-line--right',
      'zre-picture-line',
      // The line after the last block.
      ...rooms()
        .slice(4)
        .map(() => ''),
    ]);
    expect(rooms()[0]?.[1]).toContain('text-align: center');
  });

  it('is only its name as soon as a word stands beside it, and has it back as the word is gone', async () => {
    await open([p(drawing('plan'), text(' ')), p(text('Below'))]);
    const [line] = paragraphs();
    const image = picture();
    const chip = line?.querySelector('.zre-chip');
    const inside = () => [...(chip?.querySelectorAll('*') ?? [])];
    const before = inside();
    // A phone's keyboard counts a picture as a letter of the text: there is none for it to count.
    expect(before.filter((element) => element instanceof HTMLImageElement)).toEqual([]);

    // A blank more is nothing to read: the picture, already loaded, stays the one it is.
    editor.commands.insertContentAt(3, ' ');
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' it');
    expect(picture()).toBe(image);

    editor.view.dispatch(editor.state.tr.insertText('l', 4));
    expect(lines()[0]).toEqual(['Sơ đồ bàn  l', null]);
    expect(rooms()[0]).toEqual(['', '']);
    // The line and the chip are the ones they were: a word being composed there goes on.
    expect([paragraphs()[0], paragraphs()[0]?.querySelector('.zre-chip')]).toEqual([line, chip]);
    // Nor did anything in the chip change, before the word: the keyboard's places in the text are the same.
    expect(inside()).toEqual(before);
    expect(editor.state.doc.firstChild?.textBetween(1, 4)).toBe('  l');

    editor.view.dispatch(editor.state.tr.delete(4, 5));
    expect(lines()[0]).toEqual(['Sơ đồ bàn  ', PLAN.src]);
    expect(picture()).toBe(image);
    expect(asked).toHaveLength(1);
  });

  it('waits with a chip just put in, which may be the first word of a sentence', async () => {
    await open([p(text('Above')), p()]);
    editor.commands.insertContentAt(8, [drawing('plan'), text(' ')]);
    await settle(ALONE_FOR - 50);
    // Known by now, and its name with it.
    expect(lines()[1]).toEqual(['Sơ đồ bàn ', null]);
    await settle(60);
    expect(lines()[1]).toEqual(['Sơ đồ bàn ', PLAN.src]);

    // Another, written on at once: no picture comes and goes.
    editor.commands.insertContentAt(editor.state.doc.content.size, p(drawing('tall'), text(' ')));
    const end = editor.state.doc.content.size;
    await settle(ALONE_FOR - 100);
    editor.view.dispatch(editor.state.tr.insertText('là', end - 1));
    await settle(ALONE_FOR * 2);
    expect(lines()[2]).toEqual(['Stored tall là', null]);
    // The one before it was never touched.
    expect(lines()[1]?.[1]).toBe(PLAN.src);
  });

  it('comes in a while, whoever goes on writing elsewhere', async () => {
    await open([p(text('Above')), p()]);
    editor.commands.insertContentAt(8, drawing('plan'));
    for (let round = 0; round < 6; round += 1) {
      await settle(ALONE_FOR / 4);
      editor.view.dispatch(editor.state.tr.insertText('.', 6 + round));
    }

    expect(lines()).toEqual([
      ['Above......', null],
      ['Sơ đồ bàn', PLAN.src],
    ]);
  });

  it('is drawn once the word being composed is done, not in the middle of it', async () => {
    let answer: () => void = () => undefined;
    resolve.mockImplementation(
      (ids) => new Promise((tell) => (answer = () => tell(Object.fromEntries(ids.map((id) => [id, states[id]!]))))),
    );
    await open([p(drawing('plan')), p(text('Hop'))]);
    const composing = vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
    const drawn = vi.spyOn(editor.view, 'updateState');
    answer();
    await settle(ALONE_FOR);
    expect(lines()[0]).toEqual(['Sơ đồ bàn', null]);
    expect(drawn).not.toHaveBeenCalled();

    composing.mockReturnValue(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await settle(100);
    expect(lines()[0]).toEqual(['Sơ đồ bàn', PLAN.src]);
  });

  it('is only its name where the picture does not load, and has the one there is by now', async () => {
    lost.add(PLAN.src);
    // Not loaded before it comes near the screen, a while later.
    let near: () => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        public constructor(tell: IntersectionObserverCallback) {
          const targets: Element[] = [];
          this.observe = (target) => targets.push(target);
          const before = near;
          near = () => {
            before();
            tell(
              targets.splice(0).map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry),
              this as never,
            );
          };
        }
        public observe: (target: Element) => void;
        public readonly unobserve = () => undefined;
        public readonly disconnect = () => undefined;
      },
    );
    await open([p(drawing('plan')), p(drawing('tall'))]);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(rooms()[0]?.[0]).toBe('zre-picture-line');
    expect(asked).toEqual([]);

    await settle(5_000);
    const next = { ...PLAN, src: 'https://cdn.example/plan-newer.png' };
    states['plan'] = { access: true, label: 'Sơ đồ bàn', picture: next };
    const other = picture(1);
    near();
    await settle();
    expect(lines()[1]?.[1]).toBe(TALL.src);
    near();
    await settle();

    expect(resolve.mock.calls.map(([ids]) => ids)).toEqual([['plan', 'tall'], ['plan']]);
    expect(lines()[0]?.[1]).toBe(next.src);
    // The other line's was not drawn anew.
    expect(picture(1)).toBe(other);
  });

  it('asks no more than once for one that is gone for good, and tries it again a minute later', async () => {
    lost.add(PLAN.src);
    await open([p(drawing('plan'))]);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(lines()[0]).toEqual(['Sơ đồ bàn', null]);
    expect(rooms()[0]?.[0]).toBe('');

    lost.clear();
    await settle(61_000);
    expect(asked).toHaveLength(1);
    editor.view.dom.dispatchEvent(new Event('focus'));
    await settle();
    expect(lines()[0]?.[1]).toBe(PLAN.src);
    expect(asked).toHaveLength(2);
  });

  it('takes a press on it for one on the chip: its row in an editor, the drawing where nothing can be edited', async () => {
    await open([p(drawing('plan'), text(' ')), p(text('Below'))]);
    caretAt(6);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    picture()?.dispatchEvent(press);
    picture()?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    // Right after the chip.
    expect(editor.state.selection).toMatchObject({ from: 2, to: 2 });
    expect(press.defaultPrevented).toBe(true);
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(opened).not.toHaveBeenCalled();

    editor.setEditable(false);
    picture()?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(opened).toHaveBeenCalledWith({ kind: 'drawing', id: 'plan' });
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('keeps it as its name changes, and lets go of both with the chip', async () => {
    await open([p(drawing('plan')), p(text('Below'))]);
    const image = picture();
    await settle(61_000);
    states['plan'] = { access: true, label: 'Sơ đồ mới', picture: { ...PLAN } };
    editor.view.dom.dispatchEvent(new Event('focus'));
    await settle();
    expect(lines()[0]).toEqual(['Sơ đồ mới', PLAN.src]);
    expect(picture()).toBe(image);

    // Backspace after a chip takes it, as anywhere.
    editor.view.dispatch(editor.state.tr.delete(1, 2));
    expect(lines()[0]).toEqual(['', null]);
    expect(rooms()[0]?.[0]).toBe('');
    editor.commands.undo();
    // Its room at once, and the picture as it has loaded again.
    expect(rooms()[0]?.[0]).toBe('zre-picture-line');
    await settle();
    expect(lines()[0]).toEqual(['Sơ đồ mới', PLAN.src]);
  });

  it('goes with the access to it', async () => {
    await open([p(drawing('plan'))]);
    expect(picture()).toBeTruthy();
    await settle(61_000);
    states['plan'] = { access: false };
    editor.view.dom.dispatchEvent(new Event('focus'));
    await settle();

    expect(lines()[0]).toEqual(['No access', null]);
    expect(rooms()[0]?.[0]).toBe('');
    // Not only unseen: it is no longer theirs to have.
    expect(editor.view.dom.querySelector('.zre-chip__picture')).toBeNull();
  });

  it('is there twice for a chip that is there twice, each its own', async () => {
    await open([p(drawing('plan'))]);
    const { state } = editor;
    // The very same node again, as a block that is duplicated is.
    editor.view.dispatch(state.tr.insert(state.doc.firstChild!.nodeSize, state.doc.firstChild!));
    await settle(ALONE_FOR);

    expect(lines().slice(0, 2)).toEqual([
      ['Sơ đồ bàn', PLAN.src],
      ['Sơ đồ bàn', PLAN.src],
    ]);
    expect(picture(0)).not.toBe(picture(1));
    expect(errors).not.toHaveBeenCalled();
  });

  it('goes on, once and not twice, as the editor’s plugins are built anew', async () => {
    await open([p(drawing('tall')), p()]);
    editor.commands.insertContentAt(4, drawing('plan'));
    await settle(100);
    const drawn = vi.spyOn(editor.view, 'updateState');
    // As a toolbar that comes later does: every plugin's view goes, and comes again.
    editor.registerPlugin(new Plugin({ key: new PluginKey('later') }));
    await settle();
    expect(lines()[0]?.[1]).toBe(TALL.src);
    drawn.mockClear();
    await settle(ALONE_FOR * 2);

    expect(lines().slice(0, 2)).toEqual([
      ['Stored tall', TALL.src],
      ['Sơ đồ bàn', PLAN.src],
    ]);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it('draws nothing more once the editor is gone', async () => {
    await open([p(text('Above')), p()]);
    editor.commands.insertContentAt(8, drawing('plan'));
    const { view } = editor;
    const drawn = vi.spyOn(view, 'updateState');
    editor.destroy();
    await settle(ALONE_FOR * 2);

    expect(drawn).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });
});
