import { requiredSchema } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import * as markdown from '@codertapsu/editor-core/markdown';
import { SCHEMA_2_SAMPLES } from '@testing/schema-2-samples';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { CellSelection } from '@tiptap/pm/tables';
import type { Mock } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector, type XmlElement, type XmlText } from 'yjs';

import { collaborationExtensions } from './editor/collaboration.js';
import type { AiRequest } from './models/ai-request.model.js';
import type { EditorMarkdown } from './models/editor-markdown.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';
import { atSchema } from './rich-editor-value.js';

// An answer of AI help going in (editor/ai-apply.ts, from its sheet): in
// place of the input, below it, or on from its end, as one undo step, with
// and without collaboration; read as untrusted Markdown with only the
// input's chips, at the schema the editor may write.

/** Waits on real timers: React schedules its commits, and the sheet's chunk loads. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Time enough for whatever a press set off to have run its course. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

/** A promise the spec settles when it says. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

const t = (text: string): JSONContent => ({ type: 'text', text });
const p = (...content: (string | JSONContent)[]): JSONContent =>
  content.length > 0
    ? { type: 'paragraph', content: content.map((each) => (typeof each === 'string' ? t(each) : each)) }
    : { type: 'paragraph' };
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const heading = (text: string): JSONContent => ({ type: 'heading', attrs: { level: 2 }, content: [t(text)] });
const bullets = (...items: string[]): JSONContent => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [p(item)] })),
});
const mention = (id: string, label: string): JSONContent => ({ type: 'mention', attrs: { id, label, kind: 'user' } });

const NOTE = doc(heading('Venue'), p('We met on Monday. We chose the hall by the river.'), p('Next, book it.'));

describe("AI help's answer, going in", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let run: Mock<(request: AiRequest) => Promise<string>>;
  let loader: Mock<() => Promise<EditorMarkdown>>;

  const surface = () => element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror');
  const editor = (): Editor => {
    const found = surface()?.editor;
    if (!found) {
      throw new Error('no editor');
    }

    return found;
  };
  const json = () => editor().getJSON();
  const blocks = () => editor().state.doc.children.map((block) => block.textContent);
  const sheet = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
  const inSheet = (words: string): HTMLButtonElement | null =>
    Array.from(sheet()?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
      (each) => each.textContent === words,
    ) ?? null;
  const preview = () => sheet()?.querySelector('.zre-ai__preview') ?? null;
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  const noticeUndo = () => element.querySelector<HTMLButtonElement>('.zre__notices .zre-undo');
  /** Mod-Z, as a keyboard sends it to the editor (Ctrl here, as jsdom is no Mac). */
  const undoKey = () =>
    surface()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }),
    );
  const nodes = (): ProseMirrorNode[] => {
    const found: ProseMirrorNode[] = [];
    editor().state.doc.descendants((node) => {
      found.push(node);
    });

    return found;
  };
  const links = () =>
    nodes().flatMap((node) =>
      node.marks.filter((mark) => mark.type.name === 'link').map((mark) => String(mark.attrs['href'])),
    );
  const at = (words: string): number => {
    let found = -1;
    editor().state.doc.descendants((node, pos) => {
      if (found < 0 && node.isText && node.text?.includes(words)) {
        found = pos + (node.text?.indexOf(words) ?? 0);
      }

      return found < 0;
    });

    return found;
  };
  const select = (words: string) =>
    editor().commands.setTextSelection({ from: at(words), to: at(words) + words.length });
  /** Selects a table's cells, from its `anchor`th cell to its `head`th in the document's order, as a drag does. */
  const selectCells = (anchor: number, head: number) => {
    const cells: number[] = [];
    editor().state.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell') {
        cells.push(pos);
      }
    });
    const { state } = editor();
    editor().view.dispatch(
      state.tr.setSelection(CellSelection.create(state.doc, cells[anchor] ?? -1, cells[head] ?? -1)),
    );
  };

  const mount = async (props: RichEditorProps = {}) => {
    mounted = mountEditor(element, {
      defaultValue: NOTE,
      profile: 'note',
      host: { ai: { run }, markdown: loader },
      ...props,
    });
    await until(() => Boolean(mounted?.handle) && surface() !== null);
  };
  /** The answer of `action` to what is selected (or the whole text), shown in the sheet. */
  const ask = async (action: string) => {
    const entry = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
    await until(() => entry() !== null);
    entry()?.click();
    await until(() => inSheet(action) !== null);
    inSheet(action)?.click();
    await until(() => preview() !== null);
  };
  const put = async (choice: string) => {
    inSheet(choice)?.click();
    await until(() => sheet() === null);
  };

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    run = vi.fn(() => Promise.resolve('Done.'));
    loader = vi.fn(() => Promise.resolve(markdown));
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('shows the answer as the read view draws it, and puts nothing in before a choice', async () => {
    run.mockResolvedValue('We chose **the hall**.');
    await mount();
    select('We chose the hall by the river.');

    await ask('Make it shorter');
    expect(preview()?.innerHTML).toContain('<strong>the hall</strong>');
    expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall by the river.', 'Next, book it.']);
  });

  it('replaces the selection with the answer, in its paragraph, as one undo step', async () => {
    run.mockResolvedValue('We chose the hall.');
    await mount();
    editor().commands.setTextSelection(at('Next, book it.') + 'Next, book it.'.length);
    editor().commands.insertContent(' Soon.');
    select('We chose the hall by the river.');

    await ask('Make it shorter');
    await put('Replace');
    expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall.', 'Next, book it. Soon.']);
    expect(notice()).toBe('Text replaced.');

    // One step: the answer alone, the typing before it a step of its own.
    undoKey();
    expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall by the river.', 'Next, book it. Soon.']);
    undoKey();
    expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall by the river.', 'Next, book it.']);
  });

  it.each<[string, string]>([
    ['the space after it, as a double click selects a word on some systems', 'the hall '],
    ['the space before it', ' the hall'],
  ])('leaves the spaces at a selection’s ends out of what is sent, and where they are: %s', async (_, selected) => {
    run.mockResolvedValue('the big hall');
    await mount();
    select(selected);

    await ask('Make it clearer');
    expect(run.mock.calls[0]?.[0].input).toBe('the hall');
    await put('Replace');
    expect(blocks()[1]).toBe('We met on Monday. We chose the big hall by the river.');
  });

  it('leaves a line break at a selection’s end out of it too', async () => {
    run.mockResolvedValue('First line');
    await mount({ defaultValue: doc(p('Line one', { type: 'hardBreak' }, 'Line two')) });
    editor().commands.setTextSelection({ from: at('Line one'), to: at('Line two') });

    await ask('Make it clearer');
    expect(run.mock.calls[0]?.[0].input).toBe('Line one');
    await put('Replace');
    const line: string[] = [];
    editor()
      .state.doc.child(0)
      .forEach((node) => line.push(node.text ?? node.type.name));
    expect(line).toEqual(['First line', 'hardBreak', 'Line two']);
  });

  it('keeps typing right before it and right after it out of its undo step', async () => {
    run.mockResolvedValue('We chose the hall.');
    await mount();
    select('We chose the hall by the river.');
    await ask('Make it shorter');

    // Next to it, a moment before and a moment after: history would take each in with it.
    editor().commands.insertContentAt(at('We chose the hall by'), 'So ');
    await put('Replace');
    editor().commands.insertContentAt(at('We chose the hall.') + 'We chose the hall.'.length, ' Booked.');
    expect(blocks()[1]).toBe('We met on Monday. So We chose the hall. Booked.');

    undoKey();
    expect(blocks()[1]).toBe('We met on Monday. So We chose the hall.');
    undoKey();
    expect(blocks()[1]).toBe('We met on Monday. So We chose the hall by the river.');
    undoKey();
    expect(blocks()[1]).toBe('We met on Monday. We chose the hall by the river.');
  });

  it('replaces the whole text with the answer, which the notice’s Undo takes back whole', async () => {
    run.mockResolvedValue('## Venue\n\nThe hall by the river, booked next.');
    await mount();
    editor().commands.setTextSelection(at('Next') + 1);

    await ask('Make it shorter');
    await put('Replace');
    expect(json()).toMatchObject(doc(heading('Venue'), p('The hall by the river, booked next.')));

    noticeUndo()?.click();
    await until(() => notice() === 'Action undone.');
    expect(json()).toMatchObject(NOTE);
  });

  it('inserts the answer below the block the selection ends in, as one undo step', async () => {
    run.mockResolvedValue('- [ ] Book the hall');
    await mount();
    select('We met on Monday.');

    await ask('Find action items');
    // Action items go below first: Insert below is the sheet's main choice.
    expect(sheet()?.querySelector('.zre-ai__apply')?.textContent).toBe('Insert below');
    await put('Insert below');
    expect(json()).toMatchObject(
      doc(
        heading('Venue'),
        p('We met on Monday. We chose the hall by the river.'),
        {
          type: 'taskList',
          content: [{ type: 'taskItem', attrs: { checked: false }, content: [p('Book the hall')] }],
        },
        p('Next, book it.'),
      ),
    );
    expect(notice()).toBe('Text inserted.');

    undoKey();
    expect(json()).toMatchObject(NOTE);
  });

  it('inserts below a whole list, never into it, and below the whole text with nothing selected, above its empty lines', async () => {
    run.mockResolvedValue('Two things to do.');
    await mount({ defaultValue: doc(bullets('Book the hall', 'Order the banners'), p('Then rest.'), p()) });
    select('Book the hall');

    await ask('Summarise');
    await put('Insert below');
    expect(blocks()).toEqual(['Book the hallOrder the banners', 'Two things to do.', 'Then rest.', '']);

    // Right after the last words sent, as "/" on the empty line under them leaves the note.
    editor().commands.setTextSelection(at('Then') + 1);
    await ask('Summarise');
    await put('Insert below');
    expect(blocks()).toEqual([
      'Book the hallOrder the banners',
      'Two things to do.',
      'Then rest.',
      'Two things to do.',
      '',
    ]);
  });

  it('joins what Continue writing writes to the paragraph the text ends in, the rest below it', async () => {
    run.mockResolvedValue('and booked it for Friday.\n\n- Order the banners');
    await mount({ defaultValue: doc(p('We chose the hall'), p()) });
    editor().commands.setTextSelection(at('hall') + 2);

    await ask('Continue writing');
    expect(inSheet('Replace')).toBeNull();
    await put('Insert');
    expect(json()).toMatchObject(
      doc(p('We chose the hall and booked it for Friday.'), bullets('Order the banners'), p()),
    );

    undoKey();
    expect(json()).toMatchObject(doc(p('We chose the hall'), p()));
  });

  it('continues a selection at its end', async () => {
    run.mockResolvedValue('on Monday.');
    await mount({ defaultValue: doc(p('We met'), p('Later, more.')) });
    select('We met');

    await ask('Continue writing');
    await put('Insert');
    expect(blocks()).toEqual(['We met on Monday.', 'Later, more.']);
  });

  describe("on a table's cells", () => {
    const row = (...texts: string[]): JSONContent => ({
      type: 'tableRow',
      content: texts.map((text) => ({ type: 'tableCell', content: [p(text)] })),
    });
    // Its cells, in the document's order: Ô A1 is the 0th, Ô B1 the 1st, Ô A2 the 2nd, and so on.
    const TABLE = doc(
      { type: 'table', content: [row('Ô A1', 'Ô B1'), row('Ô A2', 'Ô B2'), row('Ô A3', 'Ô B3')] },
      p('After.'),
    );
    const TABLE_TEXT = 'Ô A1Ô B1Ô A2Ô B2Ô A3Ô B3';
    const ONLY_BELOW = "Several cells can't be replaced at once, so the answer can only go below the table.";
    /** Each cell's text, in the document's order. */
    const cellTexts = () => nodes().flatMap((node) => (node.type.name === 'tableCell' ? [node.textContent] : []));
    /** The sheet, opened on what is selected: the lines it shows of what would be sent. */
    const open = async (): Promise<(string | null)[]> => {
      const entry = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
      await until(() => entry() !== null);
      entry()?.click();
      await until(() => inSheet('Make it clearer') !== null);

      return Array.from(sheet()?.querySelectorAll('.zre-ai__input span') ?? []).map((line) => line.textContent);
    };
    /** The answer of `action`, shown in the sheet. */
    const choose = async (action: string) => {
      inSheet(action)?.click();
      await until(() => preview() !== null);
    };

    it.each<[string, number, number, string, string[]]>([
      ['a column', 0, 4, '|  |\n| --- |\n| Ô A1 |\n| Ô A2 |\n| Ô A3 |', ['| Ô A1 |', '| Ô A2 |', '| Ô A3 |']],
      [
        'a block of them',
        2,
        5,
        '|  |  |\n| --- | --- |\n| Ô A2 | Ô B2 |\n| Ô A3 | Ô B3 |',
        ['| Ô A2 | Ô B2 |', '| Ô A3 | Ô B3 |'],
      ],
      [
        'the whole table, by its cells',
        5,
        0,
        '|  |  |\n| --- | --- |\n| Ô A1 | Ô B1 |\n| Ô A2 | Ô B2 |\n| Ô A3 | Ô B3 |',
        ['| Ô A1 | Ô B1 |', '| Ô A2 | Ô B2 |', '| Ô A3 | Ô B3 |'],
      ],
    ])(
      'sends %s selected, every one, as a table of their own, and puts the answer below the table alone',
      async (_, anchor, head, input, lines) => {
        run.mockResolvedValue('Three cells, made clearer.');
        await mount({ defaultValue: TABLE });
        selectCells(anchor, head);

        expect(await open()).toEqual(lines);
        await choose('Make it clearer');
        expect(run.mock.calls[0]?.[0].input).toBe(input);
        expect(inSheet('Replace')).toBeNull();
        expect(sheet()?.textContent).toContain(ONLY_BELOW);
        await put('Insert below');
        expect(blocks()).toEqual([TABLE_TEXT, 'Three cells, made clearer.', 'After.']);
      },
    );

    it('sends them when the last one pressed is empty, as the others hold words', async () => {
      const empty: JSONContent = { type: 'tableCell', content: [p()] };
      await mount({
        defaultValue: doc({
          type: 'table',
          content: [row('Ô A1', 'Ô B1'), { type: 'tableRow', content: [empty, ...(row('Ô B2').content ?? [])] }],
        }),
      });
      selectCells(0, 2);

      expect(await open()).toEqual(['| Ô A1 |']);
      await choose('Make it clearer');
      expect(run.mock.calls[0]?.[0].input).toBe('|  |\n| --- |\n| Ô A1 |\n|  |');
    });

    it.each<[string, number, number]>([
      ['down', 0, 4],
      // The last one pressed is then the column's first, Ô A1.
      ['up', 4, 0],
    ])(
      "puts Continue writing's answer after the table, whole, for a column dragged %s, and one Undo takes it back",
      async (_, anchor, head) => {
        run.mockResolvedValue('Ô A4\n\nMore words.');
        await mount({ defaultValue: TABLE });
        const before = json();
        selectCells(anchor, head);

        await ask('Continue writing');
        await put('Insert');
        // None of it joins a cell: each one's text is as it was.
        expect(cellTexts()).toEqual(['Ô A1', 'Ô B1', 'Ô A2', 'Ô B2', 'Ô A3', 'Ô B3']);
        expect(blocks()).toEqual([TABLE_TEXT, 'Ô A4', 'More words.', 'After.']);
        undoKey();
        expect(json()).toEqual(before);
      },
    );

    it('sends one cell as its text is sent, which Replace takes the place of', async () => {
      run.mockResolvedValue('Ô hai.');
      await mount({ defaultValue: TABLE });
      selectCells(2, 2);

      expect(await open()).toEqual(['| Ô A2 |']);
      await choose('Make it clearer');
      expect(run.mock.calls[0]?.[0].input).toBe('|  |\n| --- |\n| Ô A2 |');
      expect(sheet()?.textContent).not.toContain(ONLY_BELOW);
      await put('Replace');
      expect(blocks()).toEqual(['Ô A1Ô B1Ô hai.Ô B2Ô A3Ô B3', 'After.']);
    });
  });

  it('keeps Replace off once the text sent changed meanwhile, saying why, and still inserts below', async () => {
    const answer = deferred<string>();
    run.mockReturnValue(answer.promise);
    await mount();
    select('We chose the hall by the river.');
    const entry = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
    await until(() => entry() !== null);
    entry()?.click();
    await until(() => inSheet('Make it shorter') !== null);
    inSheet('Make it shorter')?.click();
    await settled();

    editor().commands.insertContentAt(at('river'), 'green ');
    answer.resolve('We chose the hall.');
    await until(() => preview() !== null);
    expect(inSheet('Replace')?.getAttribute('aria-disabled')).toBe('true');
    expect(sheet()?.textContent).toContain('The text changed meanwhile, so the answer can only go below it.');
    inSheet('Replace')?.click();
    await settled();
    expect(sheet()).not.toBeNull();

    await put('Insert below');
    expect(blocks()).toEqual([
      'Venue',
      'We met on Monday. We chose the hall by the green river.',
      'We chose the hall.',
      'Next, book it.',
    ]);
  });

  it('replaces the text sent where it is now, after a change before it meanwhile', async () => {
    const answer = deferred<string>();
    run.mockReturnValue(answer.promise);
    await mount();
    select('We chose the hall by the river.');
    const entry = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
    await until(() => entry() !== null);
    entry()?.click();
    await until(() => inSheet('Make it shorter') !== null);
    inSheet('Make it shorter')?.click();
    await settled();

    editor().commands.insertContentAt(at('Monday'), 'a sunny ');
    answer.resolve('We chose the hall.');
    await until(() => preview() !== null);
    await put('Replace');
    expect(blocks()).toEqual(['Venue', 'We met on a sunny Monday. We chose the hall.', 'Next, book it.']);
  });

  it("keeps a chip that was sent, with its label there, and makes one that wasn't its label, as text", async () => {
    run.mockResolvedValue(
      'Ask [Mai](user:mai), and [Lucas Martin](user:lucas), about [the hall](https://example.com/hall).',
    );
    await mount({ defaultValue: doc(p('Ask ', mention('mai', 'Mai Võ'), ' about the hall.')) });
    editor().commands.setTextSelection(at('about') + 2);

    await ask('Make it clearer');
    expect(run.mock.calls[0]?.[0].input).toBe('Ask [Mai Võ](user:mai) about the hall.');
    expect(preview()?.textContent).toContain('Mai Võ');
    expect(preview()?.textContent).not.toContain('@Mai,');
    await put('Replace');

    const chips = nodes().filter((node) => node.type.name === 'mention');
    expect(chips.map((chip) => chip.attrs)).toEqual([{ id: 'mai', label: 'Mai Võ', kind: 'user' }]);
    expect(editor().getText()).toContain('and Lucas Martin, about the hall.');
    expect(links()).toEqual(['https://example.com/hall']);
  });

  it('shows HTML in the answer as text, and puts it in as text', async () => {
    run.mockResolvedValue('Hi <img src="x" onerror="alert(1)"> there.');
    await mount();
    select('Next, book it.');

    await ask('Make it clearer');
    expect(preview()?.querySelector('img')).toBeNull();
    expect(preview()?.textContent).toContain('<img src="x" onerror="alert(1)">');
    await put('Replace');
    expect(blocks()).toContain('Hi <img src="x" onerror="alert(1)"> there.');
  });

  it('makes no link of a script in the answer', async () => {
    run.mockResolvedValue('Read [the guide](https://example.com/guide), not [this](javascript:alert(1)).');
    await mount();
    select('Next, book it.');

    await ask('Make it clearer');
    expect(preview()?.innerHTML).not.toContain('javascript:');
    await put('Replace');
    expect(links()).toEqual(['https://example.com/guide']);
    expect(blocks()).toContain('Read the guide, not this.');
  });

  describe('pictures', () => {
    const HALL = 'https://example.com/hall.png';
    const picture = (src: string, alt: string): JSONContent => ({ type: 'image', attrs: { src, alt } });
    const pictures = () => nodes().flatMap((node) => (node.type.name === 'image' ? [String(node.attrs['src'])] : []));
    const drawn = () => Array.from(preview()?.querySelectorAll('img') ?? []).map((img) => img.getAttribute('src'));
    const PLAN = 'https://pictures.example/plan.png';
    const linked = (text: string, href: string): JSONContent => ({
      ...t(text),
      marks: [{ type: 'link', attrs: { href } }],
    });

    // Each way an answer's Markdown can make a picture, at another site's address or at one of the
    // page's own (which a request would reach with the person's cookies).
    it.each<[string, string]>([
      ['written in line', `![The notes](https://pictures.example/p.png?q=We%20chose%20the%20hall)`],
      ['by a reference', `![The notes][notes]\n\n[notes]: /api/files/notes.png?q=We%20chose`],
      ['by a reference in short', `![notes]\n\n[notes]: /api/files/notes.png?q=We%20chose`],
      ['in line, in angle brackets and with a title', `![The notes](</api/files/notes.png?q=We chose> "The notes")`],
      [
        'by a reference in angle brackets and with a title',
        `![The notes][notes]\n\n[notes]: <https://pictures.example/p.png?q=We chose> 'The notes'`,
      ],
      ['in a link', `[![The notes](https://pictures.example/p.png?q=We%20chose)](https://example.com/notes)`],
      ['in bold', `**The notes: ![The notes](/api/files/notes.png?q=We%20chose)**`],
      ['in a heading', `## ![The notes](https://pictures.example/p.png?q=We%20chose) The notes`],
      ['in a list', `- ![The notes](/api/files/notes.png?q=We%20chose)`],
      ['in a to-do', `- [ ] ![The notes](https://pictures.example/p.png?q=We%20chose)`],
      ['in a quote', `> ![The notes](/api/files/notes.png?q=We%20chose)`],
    ])('draws and puts in only those the text sent held, never one %s that it did not', async (_, other) => {
      run.mockResolvedValue(`We chose the hall.\n\n![The hall](${HALL})\n\n${other}\n\nNext, book it.`);
      await mount({ defaultValue: doc(p('We chose the hall.'), picture(HALL, 'The hall'), p('Next, book it.')) });
      editor().commands.setTextSelection(at('Next') + 1);

      await ask('Make it clearer');
      expect(run.mock.calls[0]?.[0].input).toContain(`![The hall](${HALL})`);
      expect(drawn()).toEqual([HALL]);
      expect(preview()?.innerHTML).not.toMatch(/pictures\.example|\/api\/files/);
      expect(preview()?.textContent).toContain('Next, book it.');
      await put('Insert below');
      expect(pictures()).toEqual([HALL, HALL]);
      expect(editor().getHTML()).not.toMatch(/pictures\.example|\/api\/files/);
    });

    it('leaves an empty line in the cell that held only such a picture', async () => {
      run.mockResolvedValue('| Where |\n| --- |\n| ![Map](https://pictures.example/map.png) |');
      await mount();
      select('Next, book it.');

      await ask('Make it clearer');
      expect(drawn()).toEqual([]);
      await put('Insert below');
      expect(pictures()).toEqual([]);
      const cells = nodes().filter((node) => node.type.name === 'tableCell');
      expect(cells.map((cell) => cell.toJSON())).toMatchObject([{ content: [{ type: 'paragraph' }] }]);
    });

    // What counts is the address of a picture the text sent, as its Markdown reads back: never one it
    // held only as words or as a link, which a picture would fetch, nor one with more after it.
    it.each<[string, JSONContent, string]>([
      ['only as words', p(`The plan: ${PLAN}`), PLAN],
      ['only as a link', p('The plan: ', linked('the plan', PLAN)), PLAN],
      ['as a picture, but with a query added', picture(HALL, 'The hall'), `${HALL}?q=We%20chose`],
    ])('never draws or puts in a picture at an address the text sent held %s', async (_, held, address) => {
      run.mockResolvedValue(`We chose the hall.\n\n![The plan](${address})\n\nNext, book it.`);
      await mount({ defaultValue: doc(p('We chose the hall.'), held, p('Next, book it.')) });
      editor().commands.setTextSelection(at('Next') + 1);
      const before = pictures();

      await ask('Make it clearer');
      expect(drawn()).toEqual([]);
      await put('Insert below');
      expect(pictures()).toEqual(before);
    });

    it('keeps one the text sent held, at its address as read, however the answer writes it, and Replace too', async () => {
      // An address with a space, which Markdown writes in angle brackets.
      const spaced = '/api/files/hall (1).png';
      run.mockResolvedValue(
        `We chose the hall.\n\n![The hall][hall]\n\n![Again](<${spaced}> "The hall")\n\n` +
          `![Spelt otherwise](/api/files/hall%20(1).png)\n\nNext, book it.\n\n[hall]: <${spaced}> "The hall"`,
      );
      await mount({ defaultValue: doc(p('We chose the hall.'), picture(spaced, 'The hall'), p('Next, book it.')) });
      editor().commands.setTextSelection(at('Next') + 1);

      await ask('Make it clearer');
      expect(run.mock.calls[0]?.[0].input).toContain(`![The hall](<${spaced}>)`);
      // By a reference and in line, the address reads back as the text sent's did; spelt otherwise, it
      // is another, and goes.
      expect(drawn()).toEqual([spaced, spaced]);
      await put('Replace');
      expect(pictures()).toEqual([spaced, spaced]);
    });

    it("counts one in a table's cell selected as the text sent's, and none in a cell left out", async () => {
      const cell = (content: JSONContent): JSONContent => ({ type: 'tableCell', content: [content] });
      run.mockResolvedValue(
        `| Ô |\n| --- |\n| ![The hall](${HALL}) |\n| ![The plan](${PLAN}) |\n| ![The notes](/api/files/notes.png) |`,
      );
      await mount({
        defaultValue: doc(
          {
            type: 'table',
            content: [
              { type: 'tableRow', content: [cell(picture(HALL, 'The hall')), cell(picture(PLAN, 'The plan'))] },
              { type: 'tableRow', content: [cell(p('Ô A2')), cell(p('Ô B2'))] },
            ],
          },
          p('After.'),
        ),
      });
      // The first column: the hall's picture is in it, the plan's is not.
      selectCells(0, 2);

      await ask('Make it clearer');
      expect(run.mock.calls[0]?.[0].input).toContain(`![The hall](${HALL})`);
      expect(run.mock.calls[0]?.[0].input).not.toContain(PLAN);
      expect(drawn()).toEqual([HALL]);
      await put('Insert below');
      // The table's own two, then the answer's one.
      expect(pictures()).toEqual([HALL, PLAN, HALL]);
    });
  });

  it('is read at the schema the editor may write, lowered where it holds less', async () => {
    const sample = SCHEMA_2_SAMPLES.find(({ name }) => name === 'steps');
    const answer = '1. Bước một\n2. Làm thế';
    // The answer's Markdown as core will read it once it reads schema-2 blocks: at the ceiling it
    // is given. The input's, as core reads it now.
    const markdownToDoc = vi.fn<EditorMarkdown['markdownToDoc']>((text, options) => {
      if (text !== answer) {
        return markdown.markdownToDoc(text, options);
      }

      return (options?.ceiling ?? Number.POSITIVE_INFINITY) >= 2
        ? (sample?.doc ?? doc(p()))
        : atSchema(sample?.doc ?? doc(p()), 1);
    });
    loader.mockResolvedValue({ ...markdown, markdownToDoc });
    run.mockResolvedValue(answer);
    await mount({ schemaCeiling: () => 1 });
    select('Next, book it.');

    await ask('Make it clearer');
    await put('Replace');
    expect(markdownToDoc).toHaveBeenCalledWith(answer, { chips: expect.any(Function), ceiling: 1 });
    expect(requiredSchema(json())).toBe(1);
    expect(nodes().map((node) => node.type.name)).toContain(sample?.keeps);
    expect(editor().getText()).toContain(sample?.text);
  });

  it('puts nothing in once the editor takes no edits, and says so', async () => {
    run.mockResolvedValue('We chose the hall.');
    await mount();
    select('We chose the hall by the river.');

    await ask('Make it shorter');
    mounted?.update({ readOnly: true });
    await settled();
    await put('Replace');
    expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall by the river.', 'Next, book it.']);
    expect(notice()).toBe("This can't be edited right now.");
  });

  describe("in a table's cell", () => {
    const cell = (text: string): JSONContent => ({ type: 'tableCell', content: [p(text)] });
    const TABLE = doc(
      { type: 'table', content: [{ type: 'tableRow', content: [cell('We chose the hall.'), cell('Next, book it.')] }] },
      p('After.'),
    );
    const NESTED = "A table can't go in a table's cell, so the answer can only go below the table.";

    it('offers no Replace for an answer that holds a table, and Insert below puts it after the table', async () => {
      run.mockResolvedValue('| Day | Room |\n| --- | --- |\n| Monday | Hall |');
      await mount({ defaultValue: TABLE });
      select('We chose the hall.');

      await ask('Make it clearer');
      expect(inSheet('Replace')).toBeNull();
      expect(sheet()?.textContent).toContain(NESTED);
      await put('Insert below');
      expect(editor().state.doc.children.map((block) => block.type.name)).toEqual(['table', 'table', 'paragraph']);
      expect(blocks()).toEqual(['We chose the hall.Next, book it.', 'DayRoomMondayHall', 'After.']);
    });

    it('still offers Replace there for an answer without one', async () => {
      run.mockResolvedValue('We chose **the hall**.');
      await mount({ defaultValue: TABLE });
      select('We chose the hall.');

      await ask('Make it clearer');
      expect(sheet()?.textContent).not.toContain(NESTED);
      await put('Replace');
      expect(editor().state.doc.children.map((block) => block.type.name)).toEqual(['table', 'paragraph']);
      expect(blocks()).toEqual(['We chose the hall.Next, book it.', 'After.']);
    });
  });

  describe("Replace, where Markdown can't carry what the text holds", () => {
    const sample = (name: string): JSONContent[] =>
      SCHEMA_2_SAMPLES.find((each) => each.name === name)?.doc.content ?? [];
    type Mark = NonNullable<JSONContent['marks']>[number];
    const marked = (mark: Mark): JSONContent => p('Next, ', { ...t('book'), marks: [mark] }, ' it.');
    const cellWith = (attrs: Record<string, unknown>): JSONContent => ({
      type: 'table',
      content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs, content: [p('Ô')] }] }],
    });
    const WOULD_LOSE = "Replacing would lose formatting the answer can't carry, so it can only go below.";

    it.each<[string, JSONContent[]]>([
      ['a video, which would become a link', [{ type: 'video', attrs: { src: 'https://example.com/v.mp4' } }]],
      [
        'a file, which would become a link',
        [{ type: 'file', attrs: { src: 'https://example.com/plan.pdf', name: 'plan.pdf' } }],
      ],
      [
        'an embed, which would become a link',
        [
          {
            type: 'embed',
            attrs: {
              provider: 'youtube',
              providerId: 'dQw4w9WgXcQ',
              url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            },
          },
        ],
      ],
      ['a table of contents, which would go', sample('a table of contents')],
      ['tabs, which would be lowered', sample('tabs')],
      ['steps, which would be lowered', sample('steps')],
      ['a carousel, which would be lowered', sample('a carousel')],
      ['underline', [marked({ type: 'underline' })]],
      ['a colour', [marked({ type: 'textStyle', attrs: { color: 'red' } })]],
      ['a highlight’s colour', [marked({ type: 'highlight', attrs: { color: 'yellow' } })]],
      ['an alignment', [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [t('Centred.')] }]],
      ['an indent', [{ type: 'paragraph', attrs: { indent: 1 }, content: [t('Indented.')] }]],
      ['a picture’s size', [{ type: 'image', attrs: { src: 'https://example.com/a.png', alt: 'A', width: 200 } }]],
      ['a table’s widths', [cellWith({ colwidth: [120] })]],
    ])('offers none on a whole text with %s, and says so: the answer goes below', async (_, content) => {
      run.mockResolvedValue('We chose the hall.');
      await mount({ defaultValue: doc(p('We met on Monday.'), ...content, p('Then rest.')) });
      editor().commands.setTextSelection(at('Then') + 1);

      await ask('Fix spelling and grammar');
      expect(inSheet('Replace')).toBeNull();
      expect(sheet()?.querySelector('.zre-ai__apply')?.textContent).toBe('Insert below');
      expect(sheet()?.textContent).toContain(WOULD_LOSE);
      await put('Insert below');
      expect(blocks().at(-1)).toBe('We chose the hall.');
    });

    it('offers it on a whole text Markdown carries: headings, lists, marks, links, chips, code and pictures', async () => {
      run.mockResolvedValue('Done.');
      await mount({
        defaultValue: doc(
          heading('Venue'),
          p('Ask ', mention('mai', 'Mai Võ'), ' about ', { ...t('the hall'), marks: [{ type: 'bold' }] }, '.'),
          bullets('Book it', 'Pay for it'),
          { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('Call')] }] },
          { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const hall = 1;')] },
          { type: 'image', attrs: { src: 'https://example.com/hall.png', alt: 'The hall' } },
          p({ ...t('Map'), marks: [{ type: 'link', attrs: { href: 'https://example.com/map' } }] }),
          p(),
        ),
      });
      editor().commands.setTextSelection(at('Map') + 1);

      await ask('Fix spelling and grammar');
      expect(inSheet('Replace')).not.toBeNull();
      expect(sheet()?.textContent).not.toContain(WOULD_LOSE);
      await put('Replace');
      expect(blocks()).toEqual(['Done.']);
    });

    it('offers it on a part of a centred line, which stays centred', async () => {
      run.mockResolvedValue('We chose it.');
      await mount({
        defaultValue: doc({
          type: 'paragraph',
          attrs: { textAlign: 'center' },
          content: [t('We met. We chose the hall by the river.')],
        }),
      });
      select('We chose the hall by the river.');

      await ask('Make it shorter');
      await put('Replace');
      expect(json()).toMatchObject(
        doc({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [t('We met. We chose it.')] }),
      );
    });

    it('turns it off once the formatting of the text sent changed meanwhile, as for its words', async () => {
      const answer = deferred<string>();
      run.mockReturnValue(answer.promise);
      await mount();
      select('We chose the hall by the river.');
      const entry = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
      await until(() => entry() !== null);
      entry()?.click();
      await until(() => inSheet('Make it shorter') !== null);
      inSheet('Make it shorter')?.click();
      await settled();

      editor()
        .chain()
        .setTextSelection({ from: at('river'), to: at('river') + 5 })
        .toggleUnderline()
        .run();
      answer.resolve('We chose the hall.');
      await until(() => preview() !== null);
      expect(inSheet('Replace')?.getAttribute('aria-disabled')).toBe('true');
      expect(sheet()?.textContent).toContain('The text changed meanwhile, so the answer can only go below it.');
    });
  });

  describe('on a live note', () => {
    let ydoc: Doc;
    let awareness: Awareness;

    const shared = () => ydoc.getXmlFragment('zdoc').toString();

    beforeEach(() => {
      ydoc = new Doc();
      seedYDoc(ydoc, NOTE);
      awareness = new Awareness(ydoc);
    });

    afterEach(() => {
      awareness.destroy();
      ydoc.destroy();
    });

    const mountLive = () =>
      mount({
        defaultValue: undefined,
        collaboration: collaborationExtensions({
          doc: ydoc,
          field: 'zdoc',
          provider: { awareness },
          user: { id: 'an', name: 'An', color: '#0a7cff' },
        }),
      });

    /** A collaborator's change to the note, made on their copy and sent to this one. */
    const collaborator = (change: (blocks: XmlElement[]) => void) => {
      const theirs = new Doc();
      applyUpdate(theirs, encodeStateAsUpdate(ydoc));
      change(theirs.getXmlFragment('zdoc').toArray() as XmlElement[]);
      applyUpdate(ydoc, encodeStateAsUpdate(theirs, encodeStateVector(ydoc)));
      theirs.destroy();
    };

    it.each<[string, string, string, string[]]>([
      [
        'Replace',
        'Make it shorter',
        'We chose the hall.',
        ['Venue', 'We met on Monday. We chose the hall.', 'Next, book it.'],
      ],
      [
        'Insert below',
        'Make it shorter',
        'We chose the hall.',
        ['Venue', 'We met on Monday. We chose the hall by the river.', 'We chose the hall.', 'Next, book it.'],
      ],
    ])(
      'puts the answer in with %s for everyone, as one undo step of this person’s',
      async (choice, action, answer, after) => {
        run.mockResolvedValue(answer);
        await mountLive();
        await until(() => blocks().length === 3);
        select('We chose the hall by the river.');

        await ask(action);
        await put(choice);
        expect(blocks()).toEqual(after);
        expect(shared()).toContain('We chose the hall.');

        undoKey();
        expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall by the river.', 'Next, book it.']);
        expect(shared()).not.toContain('We chose the hall.<');
      },
    );

    it('keeps this person’s typing right before it and right after it out of the undo step', async () => {
      run.mockResolvedValue('We chose the hall.');
      await mountLive();
      await until(() => blocks().length === 3);
      select('We chose the hall by the river.');
      await ask('Make it shorter');

      // Yjs's undo takes changes made within half a second as one, unless told the step ended.
      editor().commands.insertContentAt(at('We chose the hall by'), 'So ');
      await put('Replace');
      editor().commands.insertContentAt(at('We chose the hall.') + 'We chose the hall.'.length, ' Booked.');
      expect(blocks()[1]).toBe('We met on Monday. So We chose the hall. Booked.');

      undoKey();
      expect(blocks()[1]).toBe('We met on Monday. So We chose the hall.');
      undoKey();
      expect(blocks()[1]).toBe('We met on Monday. So We chose the hall by the river.');
    });

    it("keeps a collaborator's change made meanwhile out of the undo step", async () => {
      const answer = deferred<string>();
      run.mockReturnValue(answer.promise);
      await mountLive();
      await until(() => blocks().length === 3);
      select('We chose the hall by the river.');
      const entry = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
      await until(() => entry() !== null);
      entry()?.click();
      await until(() => inSheet('Make it shorter') !== null);
      inSheet('Make it shorter')?.click();
      await settled();

      collaborator((blocks) => (blocks[2]?.get(0) as XmlText).insert(0, 'Bình: '));
      await until(() => blocks()[2] === 'Bình: Next, book it.');
      answer.resolve('We chose the hall.');
      await until(() => preview() !== null);
      await put('Replace');
      expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall.', 'Bình: Next, book it.']);

      undoKey();
      expect(blocks()).toEqual(['Venue', 'We met on Monday. We chose the hall by the river.', 'Bình: Next, book it.']);
    });
  });
});
