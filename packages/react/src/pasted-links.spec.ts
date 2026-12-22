import type { Editor, JSONContent } from '@tiptap/core';

import { pastedReference } from './editor/link-chips.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';
import type { ReferenceState } from './models/reference-state.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React commits, the chunk loads, resolve answers. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

const TASK = 'https://example.com/tasks/t-1';
const NOTE = 'https://example.com/notes/n-1';

/** A link to `href` reading `words`, as the editor stores one. */
const link = (words: string, href = words): JSONContent => ({
  type: 'text',
  text: words,
  marks: [{ type: 'link', attrs: { href } }],
});

/**
 * A provider that knows the addresses under `path` ("tasks", "notes"), and
 * resolves what `states` says once `held` lets it (at once by default).
 */
function linkProvider(path: string, states: Record<string, ReferenceState>, held: Promise<void> = Promise.resolve()) {
  const asked: string[][] = [];
  const signals: AbortSignal[] = [];
  const provider: ReferenceProvider = {
    search: () => Promise.resolve([]),
    resolve: async (ids, { signal }) => {
      asked.push([...ids]);
      signals.push(signal);
      await held;

      return Object.fromEntries(ids.flatMap((id) => (states[id] ? [[id, states[id]] as const] : [])));
    },
    parseUrl: (url) => new RegExp(`^https://example\\.com/${path}/([^/?#]+)$`, 'u').exec(url)?.[1] ?? null,
  };

  return { provider, asked, signals };
}

/** A promise held until `open` is called: an answer on its way. */
function gate() {
  let open: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { held, open: () => open() };
}

describe('a link pasted alone to a task or a note', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  /** The editor, the caret at the end of its first line. */
  const mount = async (content: JSONContent[], host: EditorHost) => {
    mounted = mountEditor(element, { host, profile: 'note', defaultValue: { type: 'doc', content } });
    await until(() => mounted?.handle != null);
    const editor = editorOf();
    const first = editor.state.doc.firstChild;
    editor.commands.setTextSelection(1 + (first?.content.size ?? 0));

    return editor;
  };

  /** Each line, read: text as it reads, a link's with "→" and where it points, a chip as "[kind:id:label]". */
  const lines = () =>
    ((editorOf().getJSON() as JSONContent).content ?? []).map((line) =>
      (line.content ?? []).map((node) =>
        node.type === 'mention'
          ? `[${String(node.attrs?.['kind'])}:${String(node.attrs?.['id'])}:${String(node.attrs?.['label'])}]`
          : `${node.text ?? ''}${(node.marks ?? [])
              .filter((mark) => mark.type === 'link')
              .map((mark) => `→${String(mark.attrs?.['href'])}`)
              .join('')}`,
      ),
    );
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const button = () => element.querySelector<HTMLButtonElement>('.zre__notices .zre-undo');

  /** jsdom has no ClipboardEvent: a plain paste event stands in, as the schema ceiling's spec does. */
  const event = () => Object.assign(new Event('paste'), { clipboardData: null }) as unknown as ClipboardEvent;
  const pasteText = (value: string) => editorOf().view.pasteText(value, event());
  const pasteHTML = (html: string) => editorOf().view.pasteHTML(html, event());

  it('goes in as a link, then becomes the chip of the task it points at, named as resolve says', async () => {
    const { held, open } = gate();
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch', status: 'open' } }, held);
    await mount([p(text('See '))], { references: { task: tasks.provider } });

    pasteText(TASK);
    expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);
    await until(() => tasks.asked.length === 1);
    expect(tasks.asked).toEqual([['t-1']]);
    expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);

    open();
    await until(() => notice() !== '');
    expect(lines()).toEqual([['See ', '[task:t-1:Plan the launch]']]);
    expect(notice()).toBe('Pasted as a task');
    expect(button()?.textContent).toBe('Undo');
    // The caret stays after it, where the link ended.
    expect(editorOf().state.selection.from).toBe(6);
  });

  it('does the same pasted as HTML, for a note, in Vietnamese', async () => {
    const notes = linkProvider('notes', { 'n-1': { access: true, label: 'Ghi chú họp' } });
    await mount([p(text('Xem '))], {
      references: { note: notes.provider },
      i18n: { locale: () => 'vi', subscribe: () => () => undefined },
    });

    pasteHTML(`<a href="${NOTE}">${NOTE}</a>`);
    await until(() => notice() !== '');
    expect(lines()).toEqual([['Xem ', '[note:n-1:Ghi chú họp]']]);
    expect(notice()).toBe('Đã dán thành ghi chú');
    expect(button()?.textContent).toBe('Hoàn tác');
  });

  it('stores a title of at most 512 characters, as editor-core does', async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'x'.repeat(600) } });
    await mount([p(text('See '))], { references: { task: tasks.provider } });

    pasteText(TASK);
    await until(() => notice() !== '');
    expect(lines()).toEqual([['See ', `[task:t-1:${'x'.repeat(512)}]`]]);
  });

  it('finds the address written without "https://", and spaces around it', async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    await mount([p(text('See '))], { references: { task: tasks.provider } });

    pasteText('  example.com/tasks/t-1 ');
    await until(() => notice() !== '');
    expect(lines()[0]).toContain('[task:t-1:Plan the launch]');
  });

  it("puts the link back as it was pasted on the notice's Undo, after edits since too", async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
    pasteText(TASK);
    await until(() => notice() !== '');
    editor.commands.insertContent(' today');
    editor.commands.insertContentAt(1, 'Then: ', { updateSelection: false });
    expect(lines()).toEqual([['Then: See ', '[task:t-1:Plan the launch]', ' today']]);

    button()?.click();
    await until(() => notice() === 'Action undone.');
    expect(lines()).toEqual([['Then: See ', `${TASK}→${TASK}`, ' today']]);
    expect(button()).toBeNull();
    // An undo step of its own: the editor's undo brings the chip back.
    editor.commands.undo();
    expect(lines()).toEqual([['Then: See ', '[task:t-1:Plan the launch]', ' today']]);
  });

  it("makes its Undo a step of its own: the editor's undo brings the chip back", async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
    pasteText(TASK);
    await until(() => notice() !== '');
    button()?.click();
    await until(() => notice() === 'Action undone.');

    editor.commands.undo();
    expect(lines()).toEqual([['See ', '[task:t-1:Plan the launch]']]);
  });

  it('finds a link pasted in pieces (a word of it bold) whole', async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    await mount([p(text('See '))], { references: { task: tasks.provider } });

    pasteHTML(`<a href="${TASK}">https://example.com/<strong>tasks</strong>/t-1</a>`);
    await until(() => notice() !== '');
    expect(lines()).toEqual([['See ', '[task:t-1:Plan the launch]']]);
  });

  it('takes the place of what it was pasted over, where the link mark leaves that be', async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    const editor = await mount([p(text('See the plan'))], { references: { task: tasks.provider } });
    editor.commands.setTextSelection({ from: 5, to: 13 });

    // With spaces around it, the link mark's own paste does not link the selection.
    pasteText(` ${TASK} `);
    await until(() => notice() !== '');
    expect(lines()).toEqual([['See  ', '[task:t-1:Plan the launch]', ' ']]);
  });

  it("takes the chip alone back on the editor's undo, then the paste", async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
    pasteText(TASK);
    await until(() => notice() !== '');

    editor.commands.undo();
    expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);
    editor.commands.undo();
    expect(lines()).toEqual([['See ']]);
  });

  it("keeps what is typed right after the chip out of its undo step: the editor's undo takes that back first", async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
    pasteText(TASK);
    await until(() => notice() !== '');
    // At once, as a fluent typist does: within ProseMirror's 500 ms for one step.
    editor.commands.insertContent(' now');

    editor.commands.undo();
    expect(lines()).toEqual([['See ', '[task:t-1:Plan the launch]']]);
    editor.commands.undo();
    expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);
  });

  it('leaves Undo nothing to do once the chip is gone, and the notice goes', async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
    pasteText(TASK);
    await until(() => notice() !== '');
    editor.commands.deleteRange({ from: 5, to: 6 });

    button()?.click();
    await until(() => notice() === '');
    expect(lines()).toEqual([['See ']]);
  });

  it('follows the link through what changes while resolve is out', async () => {
    const { held, open } = gate();
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
    const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
    pasteText(TASK);
    await until(() => tasks.asked.length === 1);
    // A line above, words before it, and words typed after it.
    editor.commands.insertContentAt(0, p(text('First')), { updateSelection: false });
    editor.commands.insertContentAt(editor.state.doc.child(0).nodeSize + 1, 'Now ', { updateSelection: false });
    editor.commands.insertContent(' ');
    editor.commands.insertContent('and more');

    open();
    await until(() => notice() !== '');
    expect(lines()).toEqual([['First'], ['Now See ', '[task:t-1:Plan the launch]', ' and more']]);
  });

  it('leaves the word before it as it was, a link or not', async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    await mount([p(text('See example.org'))], { references: { task: tasks.provider } });

    pasteText(` ${TASK}`);
    await until(() => notice() !== '');
    expect(lines()).toEqual([['See example.org ', '[task:t-1:Plan the launch]']]);
  });

  it('lets go of the document once the chip is in', async () => {
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
    const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
    const on = vi.spyOn(editor, 'on');
    const off = vi.spyOn(editor, 'off');

    pasteText(TASK);
    const following = on.mock.calls.find(([name]) => name === 'transaction')?.[1];
    await until(() => notice() !== '');
    expect(following).toBeDefined();
    expect(off).toHaveBeenCalledWith('transaction', following);
  });

  it('lets go of what resolve was asked once the editor goes', async () => {
    const { held } = gate();
    const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
    await mount([p(text('See '))], { references: { task: tasks.provider } });
    pasteText(TASK);
    await until(() => tasks.asked.length === 1);
    expect(tasks.signals[0]?.aborted).toBe(false);

    mounted?.destroy();
    mounted = null;
    await until(() => tasks.signals[0]?.aborted === true);
  });

  it('takes an answer from the last minute at once, and asks again for an older one before it makes the chip', async () => {
    // The page's clock alone, which answers age by: the timers run as they do.
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0));
    try {
      const states: Record<string, ReferenceState> = { 't-1': { access: true, label: 'Plan the launch' } };
      const tasks = linkProvider('tasks', states);
      const editor = await mount([p(text('See ')), p(text('And ')), p(text('Then '))], {
        references: { task: tasks.provider },
      });
      const chipped = (line: number) => () => lines()[line]?.[1]?.startsWith('[task') === true;
      /** The link pasted at the end of a line. */
      const pasteAtEndOf = (line: number) => {
        let end = 0;
        for (let index = 0; index <= line; index += 1) {
          end += editor.state.doc.child(index).nodeSize;
        }
        editor.commands.setTextSelection(end - 1);
        pasteText(TASK);
      };
      pasteText(TASK);
      await until(chipped(0));

      // Renamed since. Within the minute, its chip takes the title it had, asking nothing.
      states['t-1'] = { access: true, label: 'Plan the launch, again' };
      vi.setSystemTime(Date.now() + 59_000);
      pasteAtEndOf(1);
      await until(chipped(1));
      expect(tasks.asked).toEqual([['t-1']]);
      expect(lines()[1]).toEqual(['And ', '[task:t-1:Plan the launch]']);

      // A minute after the answer, it is asked again, and the chip takes the title it has now.
      vi.setSystemTime(Date.now() + 2_000);
      pasteAtEndOf(2);
      await until(chipped(2));
      expect(tasks.asked).toEqual([['t-1'], ['t-1']]);
      expect(lines()[2]).toEqual(['Then ', '[task:t-1:Plan the launch, again]']);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('stays a link', () => {
    /** Waits for resolve to be asked and to answer, and a while more. */
    const settled = async (asked: string[][]) => {
      await until(() => asked.length === 1);
      await pause(30);
    };

    it('without resolve, which is never asked then', async () => {
      const parsed: string[] = [];
      const provider: ReferenceProvider = {
        search: () => Promise.resolve([]),
        parseUrl: (url) => {
          parsed.push(url);

          return 't-1';
        },
      };
      await mount([p(text('See '))], { references: { task: provider } });

      pasteText(TASK);
      await pause(30);
      expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);
      expect(parsed).toEqual([]);
      expect(notice()).toBe('');
    });

    it('without access', async () => {
      const tasks = linkProvider('tasks', { 't-1': { access: false } });
      await mount([p(text('See '))], { references: { task: tasks.provider } });

      pasteText(TASK);
      await settled(tasks.asked);
      expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);
      expect(notice()).toBe('');
    });

    it('without a title, or an answer', async () => {
      const other = 'https://example.com/tasks/t-2';
      const tasks = linkProvider('tasks', { 't-1': { access: true } });
      const editor = await mount([p(text('See ')), p(text('And '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await settled(tasks.asked);
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      pasteText(other);
      await until(() => tasks.asked.length === 2);
      await pause(30);

      expect(tasks.asked).toEqual([['t-1'], ['t-2']]);
      expect(lines()).toEqual([
        ['See ', `${TASK}→${TASK}`],
        ['And ', `${other}→${other}`],
      ]);
      expect(notice()).toBe('');
    });

    it('pasted again within a minute of an answer that left it out: nothing asked, and the document let go of at once', async () => {
      const tasks = linkProvider('tasks', {});
      const editor = await mount([p(text('See ')), p(text('And '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await settled(tasks.asked);
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      const on = vi.spyOn(editor, 'on');
      const off = vi.spyOn(editor, 'off');

      pasteText(TASK);
      const following = on.mock.calls.find(([name]) => name === 'transaction')?.[1];
      expect(following).toBeDefined();
      await until(() => off.mock.calls.some(([name, listener]) => name === 'transaction' && listener === following));
      expect(tasks.asked).toEqual([['t-1']]);
      expect(lines()).toEqual([
        ['See ', `${TASK}→${TASK}`],
        ['And ', `${TASK}→${TASK}`],
      ]);
      expect(notice()).toBe('');
    });

    it('where resolve fails', async () => {
      const asked: string[][] = [];
      const provider: ReferenceProvider = {
        search: () => Promise.resolve([]),
        resolve: (ids) => {
          asked.push([...ids]);

          return Promise.reject(new Error('offline'));
        },
        parseUrl: () => 't-1',
      };
      await mount([p(text('See '))], { references: { task: provider } });

      pasteText(TASK);
      await settled(asked);
      expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);
      expect(notice()).toBe('');
    });

    it('in a code block, where resolve is never asked', async () => {
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
      await mount([{ type: 'codeBlock', content: [text('see ')] }], { references: { task: tasks.provider } });

      pasteText(TASK);
      await pause(30);
      expect(editorOf().getJSON().content?.[0]).toEqual({
        type: 'codeBlock',
        attrs: { language: null },
        content: [text(`see ${TASK}`)],
      });
      expect(tasks.asked).toEqual([]);
    });

    it('where the place became code meanwhile', async () => {
      const { held, open } = gate();
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
      const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await until(() => tasks.asked.length === 1);
      editor.commands.setCodeBlock();
      const before = editor.getJSON();

      open();
      await pause(30);
      expect(editor.getJSON()).toEqual(before);
      expect(notice()).toBe('');
    });

    it('in a section’s title, which takes a link but no chip, where resolve is never asked', async () => {
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
      const editor = await mount(
        [
          {
            type: 'details',
            content: [
              { type: 'detailsSummary', content: [text('Follow up: ')] },
              { type: 'detailsContent', content: [p(text('Chi tiết'))] },
            ],
          },
        ],
        { references: { task: tasks.provider } },
      );
      editor.commands.setTextSelection(13);
      expect(editor.state.selection.$from.parent.type.name).toBe('detailsSummary');
      const before = editor.state.doc.child(0).nodeSize;

      pasteText(TASK);
      await pause(30);
      // The title holds the link, and the section is whole.
      const title = editor.state.doc.child(0).child(0);
      expect(title.textContent).toBe(`Follow up: ${TASK}`);
      expect(title.lastChild?.marks.map((mark) => [mark.type.name, mark.attrs['href']])).toEqual([['link', TASK]]);
      expect(editor.state.doc.child(0).nodeSize).toBe(before + TASK.length);
      expect(tasks.asked).toEqual([]);
      expect(notice()).toBe('');
    });

    it('where it was moved into a section’s title meanwhile', async () => {
      const { held, open } = gate();
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
      const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await until(() => tasks.asked.length === 1);
      // The line made a section's title, the link in it.
      const line = editor.state.doc.child(0);
      editor.commands.command(({ tr }) => {
        tr.replaceWith(
          0,
          line.nodeSize,
          editor.schema.nodeFromJSON({
            type: 'details',
            content: [
              { type: 'detailsSummary', content: line.content.toJSON() as JSONContent[] },
              { type: 'detailsContent', content: [p(text('Chi tiết'))] },
            ],
          }),
        );

        return true;
      });
      const before = editor.getJSON();

      open();
      await pause(30);
      expect(editor.getJSON()).toEqual(before);
      expect(notice()).toBe('');
    });

    it('in an editor that stopped taking edits meanwhile', async () => {
      const { held, open } = gate();
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
      const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await until(() => tasks.asked.length === 1);
      editor.setEditable(false);

      open();
      await pause(30);
      expect(lines()).toEqual([['See ', `${TASK}→${TASK}`]]);
      expect(notice()).toBe('');
    });

    it('where it was edited meanwhile', async () => {
      const { held, open } = gate();
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
      const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await until(() => tasks.asked.length === 1);
      // A letter typed into it.
      editor.commands.insertContentAt(10, 'x');

      open();
      await pause(30);
      expect(lines()).toEqual([['See ', `httpsx://example.com/tasks/t-1→${TASK}`]]);
      expect(notice()).toBe('');
    });

    it('where it was pointed elsewhere meanwhile', async () => {
      const { held, open } = gate();
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
      const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await until(() => tasks.asked.length === 1);
      editor
        .chain()
        .setTextSelection({ from: 5, to: 5 + TASK.length })
        .setLink({ href: 'https://example.com/elsewhere' })
        .run();

      open();
      await pause(30);
      expect(lines()).toEqual([['See ', `${TASK}→https://example.com/elsewhere`]]);
      expect(notice()).toBe('');
    });

    it('where another like it went in beside it meanwhile: it cannot be told which', async () => {
      const { held, open } = gate();
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
      const editor = await mount([p(text('See '))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await until(() => tasks.asked.length === 1);
      editor.commands.insertContent([text(' or '), link(TASK)]);

      open();
      await pause(30);
      expect(lines()).toEqual([['See ', `${TASK}→${TASK}`, ' or ', `${TASK}→${TASK}`]]);
      expect(notice()).toBe('');
    });

    it('where it was removed meanwhile, though the same link is elsewhere', async () => {
      const { held, open } = gate();
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } }, held);
      const editor = await mount([p(text('See ')), p(link(TASK))], { references: { task: tasks.provider } });
      pasteText(TASK);
      await until(() => tasks.asked.length === 1);
      editor.commands.deleteRange({ from: 5, to: 5 + TASK.length });

      open();
      await pause(30);
      expect(lines()).toEqual([['See '], [`${TASK}→${TASK}`]]);
      expect(notice()).toBe('');
    });

    it('pasted with other words, or an address no provider knows', async () => {
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
      const notes = linkProvider('notes', {});
      const provider: ReferenceProvider = {
        ...notes.provider,
        parseUrl: () => {
          throw new Error('not a note');
        },
      };
      await mount([p(text('See '))], { references: { task: tasks.provider, note: provider } });

      pasteText(`${TASK} and more`);
      pasteText(' https://example.com/projects/p-1');
      pasteText(' mail@example.com');
      await pause(30);
      expect(tasks.asked).toEqual([]);
      expect(notice()).toBe('');
    });

    it('pasted with a chip', async () => {
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
      await mount([p(text('See '))], { references: { task: tasks.provider } });

      pasteHTML(`${TASK}<span data-type="mention" data-mention-id="mai" data-mention-name="Mai">@Mai</span>`);
      await pause(30);
      expect(lines()).toEqual([['See ', `${TASK}→${TASK}`, '[user:mai:Mai]']]);
      expect(tasks.asked).toEqual([]);
    });

    it('pasted over a selection, which it links', async () => {
      const tasks = linkProvider('tasks', { 't-1': { access: true, label: 'Plan the launch' } });
      const editor = await mount([p(text('See the plan'))], { references: { task: tasks.provider } });
      editor.commands.setTextSelection({ from: 5, to: 13 });

      pasteText(TASK);
      await pause(30);
      expect(lines()).toEqual([['See ', `the plan→${TASK}`]]);
      expect(tasks.asked).toEqual([]);
    });
  });
});

describe('pastedReference', () => {
  const tasks = linkProvider('tasks', {}).provider;
  const notes = linkProvider('notes', {}).provider;

  it("reads one web address alone, spaces around it aside, and asks the task's provider first", () => {
    const both: ReferenceProvider = { ...notes, parseUrl: () => 'n-9' };

    expect(pastedReference(` \n${TASK}\t`, { references: { task: tasks, note: both } })).toEqual({
      kind: 'task',
      id: 't-1',
      text: TASK,
      href: TASK,
      provider: tasks,
    });
    expect(pastedReference(NOTE, { references: { task: tasks, note: both } })?.id).toBe('n-9');
    expect(pastedReference('example.com/notes/n-1', { references: { note: notes } })).toMatchObject({
      text: 'example.com/notes/n-1',
      href: NOTE,
    });
  });

  it('reads nothing else, nor an id that is not one', () => {
    const answering = (id: unknown): EditorHost => ({
      references: { task: { ...tasks, parseUrl: () => id as string } },
    });

    expect(pastedReference(`${TASK} ${NOTE}`, { references: { task: tasks, note: notes } })).toBeNull();
    expect(pastedReference(`${TASK}\ufffc`, answering('t-1'))).toBeNull();
    expect(pastedReference('mailto:mai@example.com', answering('t-1'))).toBeNull();
    expect(pastedReference('tel:+84123456789', answering('t-1'))).toBeNull();
    expect(pastedReference('javascript:alert(1)', answering('t-1'))).toBeNull();
    expect(pastedReference(TASK, answering('  t-1 '))?.id).toBe('t-1');
    expect(pastedReference(TASK, answering('   '))).toBeNull();
    expect(pastedReference(TASK, answering(101))).toBeNull();
    expect(pastedReference(TASK, answering('x'.repeat(129)))).toBeNull();
    expect(pastedReference(TASK, answering('x'.repeat(128)))?.id).toHaveLength(128);
  });

  it('asks only a provider with both parseUrl and resolve', () => {
    const { resolve: _resolve, ...searchOnly } = tasks;

    expect(pastedReference(TASK, { references: { task: searchOnly } })).toBeNull();
    expect(
      pastedReference(TASK, { references: { task: { search: tasks.search, resolve: tasks.resolve } } }),
    ).toBeNull();
    expect(pastedReference(TASK, {})).toBeNull();
  });
});
