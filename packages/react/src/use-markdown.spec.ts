import { requiredSchema } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import * as markdown from '@codertapsu/editor-core/markdown';
import { SCHEMA_2_SAMPLES } from '@testing/schema-2-samples';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Mock } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector, XmlElement, type XmlFragment, XmlText } from 'yjs';

import { collaborationExtensions } from './editor/collaboration.js';
import { PROFILE_TOOLS } from './editor/profile-tools.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { EditorMarkdown } from './models/editor-markdown.model.js';
import type { EditorTextFile } from './models/editor-text-file.model.js';
import type { HistoryProvider } from './models/history-provider.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProfile } from './models/rich-editor-profile.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React schedules its commits, and what a paste needs loads. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Time enough for whatever a paste set off to have run its course: the loads, the structure, the notice. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

/** A promise the spec settles when it says. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void } {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });

  return { promise, resolve, reject };
}

const t = (text: string): JSONContent => ({ type: 'text', text });
const p = (...texts: string[]): JSONContent =>
  texts.length > 0 ? { type: 'paragraph', content: texts.map(t) } : { type: 'paragraph' };
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const heading = (level: number, text: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [t(text)],
});
const bullets = (...items: string[]): JSONContent => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [p(item)] })),
});
const linked = (text: string, href: string): JSONContent => ({
  type: 'text',
  text,
  marks: [{ type: 'link', attrs: { href } }],
});
const bold = (text: string): JSONContent => ({ type: 'text', text, marks: [{ type: 'bold' }] });
const br: JSONContent = { type: 'hardBreak' };
const cell = (...content: JSONContent[]): JSONContent => ({ type: 'tableCell', content });
const table = (...cells: JSONContent[]): JSONContent => ({
  type: 'table',
  content: [{ type: 'tableRow', content: cells }],
});
const section = (title: string): JSONContent => ({
  type: 'details',
  content: [
    { type: 'detailsSummary', content: [t(title)] },
    { type: 'detailsContent', content: [p('Body')] },
  ],
});
const steps = (title: string): JSONContent => ({
  type: 'steps',
  content: [{ type: 'step', content: [{ type: 'stepTitle', content: [t(title)] }, p('Body')] }],
});

const PASTED = '# Weekly plan\n\n- Write the report\n- Call the bank';
/** What a plain paste of it makes: a paragraph a line, blank lines dropped. */
const PLAIN = doc(p('# Weekly plan'), p('- Write the report'), p('- Call the bank'));
/** Its structure: a document that ends in a list ends in an empty line too (Tiptap's TrailingNode). */
const STRUCTURE = doc(heading(1, 'Weekly plan'), bullets('Write the report', 'Call the bank'), p());
const EMPTY = doc(p());
const PASTED_NOTICE = 'Pasted as Markdown.';

describe('pasted Markdown', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let loader: Mock<() => Promise<EditorMarkdown>>;

  const surface = () => element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror');
  /** The editor Tiptap hangs on its element. */
  const editor = (): Editor => {
    const found = surface()?.editor;
    if (!found) {
      throw new Error('no editor');
    }

    return found;
  };
  const json = () => mounted?.handle?.getJSON();
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  const noticeUndo = () => element.querySelector<HTMLButtonElement>('.zre__notices .zre-undo');
  const dockUndo = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Undo"]');
  /** Mod-Z, as a keyboard sends it to the editor (Ctrl here, as jsdom is no Mac). */
  const undoKey = () =>
    surface()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }),
    );
  /** The loader's Markdown, held back for `ms` once it is asked for: none at all for "at once". */
  const loadsAfter = (ms: number | null) => {
    if (ms === null) {
      return;
    }
    loader.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(markdown), ms)));
  };
  /** When Markdown loads, as the paste's undo step could take in the structure or not. */
  const WHEN: [string, number | null][] = [
    ['at once', null],
    ['about 100 ms after the paste, inside the time an undo step takes in', 100],
    ['about a second after the paste, past it', 1000],
  ];
  const nodes = (): ProseMirrorNode[] => {
    const found: ProseMirrorNode[] = [];
    editor().state.doc.descendants((node) => {
      found.push(node);
    });

    return found;
  };
  const types = () => nodes().map((node) => node.type.name);
  const links = () =>
    nodes().flatMap((node) =>
      node.marks.filter((mark) => mark.type.name === 'link').map((mark) => String(mark.attrs['href'])),
    );

  const mount = async (props: RichEditorProps = {}) => {
    mounted = mountEditor(element, { host: { markdown: loader }, ...props });
    await until(() => Boolean(mounted?.handle) && surface() !== null);
  };
  /**
   * A paste, as a browser sends one: jsdom has no ClipboardEvent or
   * DataTransfer, so a plain event carries the clipboard's types and data.
   */
  const paste = (data: Record<string, string>, into: Element | null = surface()) => {
    const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { types: Object.keys(data), getData: (type: string) => data[type] ?? '' },
    });
    into?.dispatchEvent(event);
  };
  const pasteText = (text: string) => paste({ 'text/plain': text });
  /** A code editor's copy from a Markdown file: its text, HTML that only colours it, and what language it is in. */
  const pasteFromCodeEditor = (text: string) =>
    paste({
      'text/plain': text,
      'text/html': `<div>${text
        .split('\n')
        .map((line) => `<div><span>${line}</span></div>`)
        .join('')}</div>`,
      'vscode-editor-data': '{"version":1,"mode":"markdown"}',
    });

  beforeAll(async () => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
    // The actions' chunk, loaded once ahead: a paste that should stay plain
    // would otherwise have its structure only after the spec looked.
    await import('./editor/markdown-actions.js');
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    loader = vi.fn(() => Promise.resolve(markdown));
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    vi.restoreAllMocks();
  });

  it('goes in plain, then takes its structure as an undo step of its own, which the notice takes back', async () => {
    await mount();

    pasteText(PASTED);
    expect(json()).toMatchObject(PLAIN);
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(STRUCTURE);
    expect(loader).toHaveBeenCalledOnce();

    noticeUndo()?.click();
    await until(() => notice() === 'Action undone.');
    expect(json()).toMatchObject(PLAIN);
    dockUndo()?.click();
    expect(json()).toMatchObject(EMPTY);
  });

  it("keeps typing just after it out of the structure's undo step, and ends the offer to undo it", async () => {
    await mount();
    pasteText(PASTED);
    await until(() => notice() === PASTED_NOTICE);

    editor().commands.insertContent('!');
    await until(() => notice() === '');
    expect(editor().getText()).toContain('Call the bank!');

    dockUndo()?.click();
    expect(json()).toMatchObject(STRUCTURE);
    dockUndo()?.click();
    expect(json()).toMatchObject(PLAIN);
  });

  // Undo steps take in what comes within 500 ms of each other (ProseMirror's
  // newGroupDelay, Yjs's captureTimeout): the structure is a step of its own
  // however soon or late it goes in.
  it.each(WHEN)(
    'is an undo step of its own when Markdown loads %s: Mod-Z leaves the text as pasted, again takes the paste back',
    async (_, ms) => {
      loadsAfter(ms);
      await mount();

      pasteText(PASTED);
      await until(() => notice() === PASTED_NOTICE);
      expect(json()).toMatchObject(STRUCTURE);
      undoKey();
      expect(json()).toMatchObject(PLAIN);
      undoKey();
      expect(json()).toMatchObject(EMPTY);
    },
  );

  it.each(WHEN)('offers Undo when Markdown loads %s, which leaves the text as pasted, as it says', async (_, ms) => {
    loadsAfter(ms);
    await mount();

    pasteText(PASTED);
    await until(() => notice() === PASTED_NOTICE);
    noticeUndo()?.click();
    await until(() => notice() === 'Action undone.');
    expect(json()).toMatchObject(PLAIN);
    undoKey();
    expect(json()).toMatchObject(EMPTY);
  });

  it("takes a code editor's paste, which puts HTML beside its text", async () => {
    await mount();

    paste({
      'text/plain': PASTED,
      'text/html':
        '<div><div><span># Weekly plan</span></div><br><div><span>- Write the report</span></div>' +
        '<div><span>- Call the bank</span></div></div>',
      'vscode-editor-data': '{"version":1,"mode":"markdown"}',
    });
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(STRUCTURE);
  });

  it("leaves a code editor's paste of another language as the block of code Tiptap makes it", async () => {
    await mount();
    // A heading, code and bold to the cheap test: a comment, a command, a shell's own asterisks.
    const code = '# Count the words\nwords=`wc -w notes.txt`\necho "**$words** words"';

    paste({
      'text/plain': code,
      'text/html': `<div><div><span>${code.replaceAll('\n', '</span></div><div><span>')}</span></div></div>`,
      'vscode-editor-data': '{"version":1,"isFromEmptySelection":false,"mode":"shellscript"}',
    });
    await settled();
    expect(loader).not.toHaveBeenCalled();
    expect(json()?.content?.[0]).toMatchObject({
      type: 'codeBlock',
      attrs: { language: 'shellscript' },
      content: [t(code)],
    });
    expect(notice()).toBe('');
  });

  it('takes its structure inside the line it was pasted into', async () => {
    await mount({ defaultValue: doc(p('See  first')) });
    editor().commands.setTextSelection(5);

    pasteText('[the guide](https://example.com/guide)');
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(
      doc({
        type: 'paragraph',
        content: [t('See '), linked('the guide', 'https://example.com/guide'), t(' first')],
      }),
    );
  });

  it.each<[string, JSONContent, number, string, JSONContent]>([
    ['in the middle of a line', doc(p('I think  today')), 9, '- see above', doc(p('I think - see above today'))],
    ['at the end of a line', doc(p('Note: ')), 7, '> not now', doc(p('Note: > not now'))],
    ['at the end of a heading', doc(heading(1, 'Plan ')), 6, '- item', doc(heading(1, 'Plan - item'), p())],
    ['at the start of a heading', doc(heading(1, 'Plan')), 1, '- item ', doc(heading(1, '- item Plan'), p())],
    [
      'at the start of a list item, whose first line takes no heading',
      doc(bullets('x')),
      3,
      '# Title ',
      doc(bullets('# Title x'), p()),
    ],
    [
      'as lines, from the middle of a line',
      doc(p('I think  today')),
      9,
      '- a\n- b',
      doc(p('I think - a'), p('- b today')),
    ],
    ['in a section title', doc(section('Title ')), 8, '# Big idea', doc(section('Title # Big idea'), p())],
    ['in a step title', doc(steps('Title ')), 9, '# Big idea', doc(steps('Title # Big idea'), p())],
  ])(
    'leaves a block pasted %s as it went in, its marker kept, and says nothing',
    async (_, before, at, text, after) => {
      await mount({ defaultValue: before });
      editor().commands.setTextSelection(at);

      pasteText(text);
      await until(() => loader.mock.calls.length > 0);
      await settled();
      expect(json()).toMatchObject(after);
      expect(notice()).toBe('');
    },
  );

  it("leaves a table pasted into a table's cell as its lines, as the editor makes no table in a table", async () => {
    await mount({ defaultValue: doc(table(cell(p()), cell(p('x')))) });
    editor().commands.setTextSelection(4);

    pasteText('| A | B |\n| --- | --- |\n| 1 | 2 |');
    await until(() => loader.mock.calls.length > 0);
    await settled();
    expect(json()).toMatchObject(
      doc(table(cell(p('| A | B |'), p('| --- | --- |'), p('| 1 | 2 |')), cell(p('x'))), p()),
    );
    expect(notice()).toBe('');
  });

  it("takes a list's structure in a table's cell", async () => {
    await mount({ defaultValue: doc(table(cell(p()), cell(p('x')))) });
    editor().commands.setTextSelection(4);

    pasteText('- a\n- b');
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(doc(table(cell(bullets('a', 'b')), cell(p('x'))), p()));
  });

  it.each<[string, JSONContent, number, JSONContent]>([
    ['at the end of a line', doc(p('Intro')), 6, doc(p('Intro'), ...(STRUCTURE.content ?? []))],
    [
      'at the start of a line',
      doc(p('Intro')),
      1,
      doc(heading(1, 'Weekly plan'), bullets('Write the report', 'Call the bank'), p('Intro')),
    ],
    [
      'in the middle of a line',
      doc(p('I think  today')),
      9,
      doc(p('I think '), heading(1, 'Weekly plan'), bullets('Write the report', 'Call the bank'), p(' today')),
    ],
  ])(
    "takes a code editor's Markdown pasted %s, where its block of code went beside the line",
    async (_, before, at, after) => {
      await mount({ defaultValue: before });
      editor().commands.setTextSelection(at);

      pasteFromCodeEditor(PASTED);
      await until(() => notice() === PASTED_NOTICE);
      expect(json()).toMatchObject(after);
    },
  );

  it("takes a code editor's Markdown as Markdown reads it, where a plain paste of it would stay as it went in", async () => {
    await mount();

    pasteFromCodeEditor('Thanks.\n> Can you send it?\nSure.');
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(
      doc(
        p('Thanks.'),
        { type: 'blockquote', content: [{ type: 'paragraph', content: [t('Can you send it?'), br, t('Sure.')] }] },
        p(),
      ),
    );
  });

  it("takes a code editor's Markdown that looks like prose, as the code editor says what it is", async () => {
    await mount();

    pasteFromCodeEditor('Just a sentence.\nAnd another.');
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(
      doc({ type: 'paragraph', content: [t('Just a sentence.'), br, t('And another.')] }, p()),
    );
  });

  it.each<[string, string]>([
    [
      'an email that quotes one line',
      'Thanks for the update.\n> Can you send it by Friday?\nSure, Thursday.\nBest,\nMinh',
    ],
    [
      'a chat message with a list, then a sentence',
      'Em gửi danh sách:\n- Báo cáo tuần\n- Hợp đồng\nAnh xem giúp em nhé',
    ],
    ['commands under a comment, from a terminal', '# deploy\ngit pull\nnpm ci'],
  ])('leaves %s as pasted, a paragraph a line, as Markdown would run its lines together', async (_, text) => {
    await mount();

    pasteText(text);
    // It looks like Markdown, and Markdown's chunk, once in, says it would not read as it looks.
    await until(() => loader.mock.calls.length > 0);
    await settled();
    expect(json()).toMatchObject(doc(...text.split('\n').map((line) => p(line))));
    expect(notice()).toBe('');
  });

  it('keeps each line of the text a line once it takes its structure', async () => {
    await mount();

    pasteText('**Hi** team,\nthe plan:\n\n- Write the report');
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(
      doc(
        { type: 'paragraph', content: [bold('Hi'), t(' team,'), br, t('the plan:')] },
        bullets('Write the report'),
        p(),
      ),
    );
  });

  it('leaves a paste of more than 100,000 characters as it went in, and loads nothing', async () => {
    await mount();
    const start = '# Log\n\n';

    pasteText(`${start}${'x'.repeat(100_001 - start.length)}`);
    await settled();
    expect(loader).not.toHaveBeenCalled();
    expect(notice()).toBe('');

    editor().commands.setContent(EMPTY);
    pasteText(`${start}${'x'.repeat(100_000 - start.length)}`);
    await until(() => notice() === PASTED_NOTICE);
    expect(types().slice(0, 2)).toEqual(['heading', 'text']);
  });

  it("leaves a paste with HTML beside its text as the HTML says, a web page's or another editor's", async () => {
    await mount();

    paste({ 'text/plain': PASTED, 'text/html': '<p># Weekly plan</p><p>- Write the report</p>' });
    await settled();
    expect(loader).not.toHaveBeenCalled();
    expect(json()).toMatchObject(doc(p('# Weekly plan'), p('- Write the report')));
    expect(notice()).toBe('');
  });

  it("reads each paste afresh: a page's paste after one another handler took is as its HTML says", async () => {
    await mount({ defaultValue: doc(p('Read the guide'), p()) });
    // An address pasted over words makes them its link, as Tiptap's link takes such a paste first.
    editor().commands.setTextSelection({ from: 6, to: 15 });
    pasteText('https://example.com/guide');
    expect(links()).toEqual(['https://example.com/guide']);

    editor().commands.setTextSelection(17);
    paste({ 'text/plain': '# Weekly plan', 'text/html': '<p># Weekly plan</p>' });
    await settled();
    expect(loader).not.toHaveBeenCalled();
    expect(json()?.content).toHaveLength(2);
    expect(json()?.content?.[1]).toMatchObject(p('# Weekly plan'));
  });

  it('leaves text that only has an asterisk or a hash in it as it went in', async () => {
    await mount();

    pasteText('5 * 3 is 15, says #maths');
    await settled();
    expect(loader).not.toHaveBeenCalled();
    expect(json()).toMatchObject(doc(p('5 * 3 is 15, says #maths')));
  });

  it('stays plain when pasted as plain text (Mod-Shift-V)', async () => {
    await mount();

    surface()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', shiftKey: true, ctrlKey: true, bubbles: true }),
    );
    pasteText(PASTED);
    await settled();
    expect(loader).not.toHaveBeenCalled();
    expect(json()).toMatchObject(PLAIN);
    expect(notice()).toBe('');
  });

  it('stays text in a code block', async () => {
    await mount({ defaultValue: doc({ type: 'codeBlock', content: [t('let a = 1;')] }) });
    editor().commands.setTextSelection(11);

    pasteText(PASTED);
    await settled();
    expect(loader).not.toHaveBeenCalled();
    expect(json()).toMatchObject(doc({ type: 'codeBlock', content: [t(`let a = 1;${PASTED}`)] }, p()));
    expect(notice()).toBe('');
  });

  it('says nothing when the paste already gave the text all the structure Markdown would', async () => {
    await mount();

    // Tiptap's own paste rules make the bold and the code as the text goes in.
    pasteText('Some **bold** words and `code`');
    await until(() => loader.mock.calls.length > 0);
    await settled();
    expect(notice()).toBe('');
    expect(types()).toEqual(['paragraph', 'text', 'text', 'text', 'text']);
    dockUndo()?.click();
    expect(json()).toMatchObject(EMPTY);
  });

  it('keeps the line break at the end of the text where the plain paste put it', async () => {
    await mount({ defaultValue: doc(p('Before'), p(), p('After')) });
    editor().commands.setTextSelection(9);

    pasteText('# Weekly plan\n');
    expect(json()).toMatchObject(doc(p('Before'), p('# Weekly plan'), p(), p('After')));
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(doc(p('Before'), heading(1, 'Weekly plan'), p(), p('After')));
  });

  it('keeps the line break at the start of the text where the plain paste put it', async () => {
    await mount({ defaultValue: doc(p('Before')) });
    editor().commands.setTextSelection(7);

    pasteText('\n# Weekly plan');
    expect(json()).toMatchObject(doc(p('Before'), p('# Weekly plan')));
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(doc(p('Before'), heading(1, 'Weekly plan'), p()));
  });

  it('follows the pasted text to where it is once loaded, the document changed before it', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount({ defaultValue: doc(p('Intro'), p()) });
    editor().commands.setTextSelection(8);

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    editor().commands.insertContentAt(1, 'Hello ');
    loading.resolve(markdown);
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(doc(p('Hello Intro'), ...(STRUCTURE.content ?? [])));
    // One step: the structure alone, the change before it kept.
    undoKey();
    expect(json()).toMatchObject(doc(p('Hello Intro'), ...(PLAIN.content ?? [])));
  });

  it('takes its structure though the person typed on right after it while it loaded', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    editor().commands.insertContent(' now');
    loading.resolve(markdown);
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(doc(heading(1, 'Weekly plan'), bullets('Write the report', 'Call the bank now'), p()));
  });

  it('takes its structure though text went in right before it while it loaded', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount({ defaultValue: doc(p('See ')) });
    editor().commands.setTextSelection(5);

    pasteText('[the guide](https://example.com/guide)');
    await until(() => loader.mock.calls.length === 1);
    editor().commands.insertContentAt(5, 'the link to ');
    loading.resolve(markdown);
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(
      doc({ type: 'paragraph', content: [t('See the link to '), linked('the guide', 'https://example.com/guide')] }),
    );
  });

  it('stays plain, and says nothing, once the pasted text changed before it loaded', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    editor().commands.insertContentAt(3, 'x');
    loading.resolve(markdown);
    await settled();
    expect(json()).toMatchObject(doc(p('# xWeekly plan'), p('- Write the report'), p('- Call the bank')));
    expect(notice()).toBe('');
  });

  // From the first line's start to the last one's end (`end`), or a character at either.
  it.each<[string, (end: number) => [number, number]]>([
    ['the pasted text', (end) => [1, end]],
    ['its first character', () => [1, 2]],
    ['its last character', (end) => [end - 1, end]],
  ])('stays plain once %s was put in again before it loaded, as it was', async (_, replaced) => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    const { state } = editor();
    const [from, to] = replaced(state.doc.content.size - 1);
    editor().view.dispatch(state.tr.replace(from, to, state.doc.slice(from, to)));
    expect(json()).toMatchObject(PLAIN);
    loading.resolve(markdown);
    await settled();
    expect(json()).toMatchObject(PLAIN);
    expect(notice()).toBe('');
  });

  it('reads nothing once the editor was torn down before it loaded, a moment before Tiptap destroys it', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    mounted?.destroy();
    mounted = null;
    const read = vi.fn(markdown.markdownToDoc);
    loading.resolve({ ...markdown, markdownToDoc: read });
    await settled();
    expect(read).not.toHaveBeenCalled();
  });

  it('reads nothing once Tiptap destroyed the editor before it loaded', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    editor().destroy();
    const read = vi.fn(markdown.markdownToDoc);
    loading.resolve({ ...markdown, markdownToDoc: read });
    await settled();
    expect(read).not.toHaveBeenCalled();
  });

  it('stays plain once the editor stopped taking edits before it loaded', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    mounted?.update({ readOnly: true });
    await until(() => !editor().isEditable);
    loading.resolve(markdown);
    await settled();
    expect(json()).toMatchObject(PLAIN);
    expect(notice()).toBe('');
  });

  it('waits for a composition under way to end before it takes its structure', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();
    // An IME writing a word at the caret, just after the pasted text.
    let composing = false;
    Object.defineProperty(editor().view, 'composing', { get: () => composing, configurable: true });

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    composing = true;
    loading.resolve(markdown);
    await settled();
    expect(json()).toMatchObject(PLAIN);
    expect(notice()).toBe('');

    composing = false;
    surface()?.dispatchEvent(new Event('compositionend'));
    await until(() => notice() === PASTED_NOTICE);
    expect(json()).toMatchObject(STRUCTURE);
  });

  it('gives the paste up when its Markdown has not loaded in 15 seconds, and leaves it as it went in', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    const timers = vi.spyOn(window, 'setTimeout');
    await mount();

    pasteText(PASTED);
    await until(() => loader.mock.calls.length === 1);
    const giveUp = timers.mock.calls.filter(([, delay]) => delay === 15_000);
    expect(giveUp).toHaveLength(1);
    (giveUp[0]?.[0] as () => void)();
    loading.resolve(markdown);
    await settled();
    expect(json()).toMatchObject(PLAIN);
    expect(notice()).toBe('');
  });

  it('loads the Markdown once for every editor it is lent to', async () => {
    const loading = deferred<EditorMarkdown>();
    loader.mockReturnValue(loading.promise);
    await mount();
    const elsewhere = document.body.appendChild(document.createElement('div'));
    const other = mountEditor(elsewhere, { host: { markdown: loader } });
    try {
      await until(() => Boolean(other.handle) && elsewhere.querySelector('.ProseMirror') !== null);

      pasteText(PASTED);
      paste({ 'text/plain': PASTED }, elsewhere.querySelector('.ProseMirror'));
      loading.resolve(markdown);
      await until(() => notice() === PASTED_NOTICE);
      await until(() => elsewhere.querySelector('.zre__notice')?.textContent === PASTED_NOTICE);
      expect(loader).toHaveBeenCalledOnce();
      expect(other.handle?.getJSON()).toMatchObject(STRUCTURE);
    } finally {
      other.destroy();
      elsewhere.remove();
    }
  });

  it.each<[string, () => Promise<EditorMarkdown>]>([
    ['fails to load', () => Promise.reject(new Error('offline'))],
    [
      'throws as it is asked for, rather than fails',
      () => {
        throw new Error('offline');
      },
    ],
  ])("stays plain when the host's Markdown %s, and the next paste asks for it again", async (_, fails) => {
    loader.mockImplementationOnce(fails);
    await mount();

    pasteText('# First');
    await until(() => loader.mock.calls.length === 1);
    await settled();
    expect(json()).toMatchObject(doc(p('# First')));
    expect(notice()).toBe('');

    pasteText('\n# Second');
    await until(() => notice() === PASTED_NOTICE);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(json()).toMatchObject(doc(p('# First'), heading(1, 'Second'), p()));
  });

  it("makes no chip of a link to a person: its label stays as text, as a refused link's does", async () => {
    await mount();

    pasteText('# Team\n\n[Ann](user:42) leads, with [Bình](user:7)');
    await until(() => notice() === PASTED_NOTICE);
    expect(types()).not.toContain('mention');
    expect(links()).toEqual([]);
    expect(editor().getText()).toContain('Ann leads, with Bình');
  });

  it('makes no link of a script, and keeps a link to a page', async () => {
    await mount();

    pasteText('Read [the guide](https://example.com/guide), not [this](javascript:alert(1))');
    await until(() => notice() === PASTED_NOTICE);
    expect(links()).toEqual(['https://example.com/guide']);
    expect(editor().getText()).toBe('Read the guide, not this');
  });

  it('is read at the schema the editor may write, with no chips, each line end a line break', async () => {
    const markdownToDoc = vi.fn(markdown.markdownToDoc);
    loader.mockResolvedValue({ ...markdown, markdownToDoc });
    await mount({ schemaCeiling: () => 1 });

    pasteText(PASTED);
    await until(() => notice() === PASTED_NOTICE);
    expect(markdownToDoc).toHaveBeenCalledExactlyOnceWith(PASTED, {
      chips: expect.any(Function),
      ceiling: 1,
      breaks: true,
    });
    const chips = markdownToDoc.mock.calls[0]?.[1]?.chips;
    expect(chips?.({ kind: 'user', id: '42', label: 'Ann' })).toBe(false);
    expect(chips?.({ kind: 'date', id: '2026-12-15', label: '15 Dec' })).toBe(false);
  });

  it('is lowered to the schema the editor may write, whatever the Markdown read into', async () => {
    const sample = SCHEMA_2_SAMPLES.find(({ name }) => name === 'steps');
    loader.mockResolvedValue({ ...markdown, markdownToDoc: () => sample?.doc ?? EMPTY });
    await mount({ schemaCeiling: () => 1 });

    pasteText('# Steps\n\n1. Bước một\n2. Làm thế');
    await until(() => notice() === PASTED_NOTICE);
    expect(requiredSchema(json() ?? EMPTY)).toBe(1);
    expect(types()).toContain(sample?.keeps);
    expect(editor().getText()).toContain(sample?.text);
  });

  it("leaves a numbered list to Tiptap's own paste of one, which makes it a list at once", async () => {
    await mount();

    // Tiptap's list keeps the asterisks as they are, where Markdown would make the words bold.
    pasteText('1. Write **the report**\n2. Call the bank');
    expect(types()).toContain('orderedList');
    await until(() => loader.mock.calls.length > 0);
    await settled();
    expect(notice()).toBe('');
    expect(editor().getText()).toContain('Write **the report**');
    dockUndo()?.click();
    expect(json()).toMatchObject(EMPTY);
  });

  it("leaves every paste as it was without the host's Markdown, and shows nothing of it", async () => {
    mounted = mountEditor(element, {});
    await until(() => Boolean(mounted?.handle) && surface() !== null);

    pasteText(PASTED);
    await settled();
    expect(json()).toMatchObject(PLAIN);
    expect(notice()).toBe('');
  });

  describe('on a live note', () => {
    let ydoc: Doc;
    let awareness: Awareness;

    const shared = () => ydoc.getXmlFragment('zdoc').toString();

    beforeEach(() => {
      ydoc = new Doc();
      seedYDoc(ydoc, EMPTY);
      awareness = new Awareness(ydoc);
    });

    afterEach(() => {
      awareness.destroy();
      ydoc.destroy();
    });

    const mountLive = () =>
      mount({
        collaboration: collaborationExtensions({
          doc: ydoc,
          field: 'zdoc',
          provider: { awareness },
          user: { id: 'an', name: 'An', color: '#0a7cff' },
        }),
      });

    it("takes its structure for everyone as an undo step of this person's own, which the notice takes back", async () => {
      await mount({
        collaboration: collaborationExtensions({
          doc: ydoc,
          field: 'zdoc',
          provider: { awareness },
          user: { id: 'an', name: 'An', color: '#0a7cff' },
        }),
      });

      pasteText(PASTED);
      expect(json()).toMatchObject(PLAIN);
      await until(() => notice() === PASTED_NOTICE);
      expect(json()).toMatchObject(STRUCTURE);
      expect(shared()).toContain('<heading');

      noticeUndo()?.click();
      await until(() => notice() === 'Action undone.');
      expect(json()).toMatchObject(PLAIN);
      expect(shared()).not.toContain('<heading');
      expect(shared()).toContain('# Weekly plan');
      dockUndo()?.click();
      expect(json()).toMatchObject(EMPTY);
      expect(shared()).not.toContain('Weekly plan');
    });

    /** A collaborator's change to the note, made on their copy and sent to this one. */
    const collaborator = (change: (blocks: XmlElement[], note: XmlFragment) => void) => {
      const theirs = new Doc();
      applyUpdate(theirs, encodeStateAsUpdate(ydoc));
      const note = theirs.getXmlFragment('zdoc');
      change(note.toArray() as XmlElement[], note);
      applyUpdate(ydoc, encodeStateAsUpdate(theirs, encodeStateVector(ydoc)));
      theirs.destroy();
    };

    // Yjs's undo manager takes in what comes within 500 ms of each other
    // (captureTimeout): the structure is this person's step of its own
    // however soon or late it goes in.
    it.each(WHEN)(
      'is an undo step of its own when Markdown loads %s: Mod-Z leaves the text as pasted for everyone, again takes the paste back',
      async (_, ms) => {
        loadsAfter(ms);
        await mountLive();

        pasteText(PASTED);
        await until(() => notice() === PASTED_NOTICE);
        expect(shared()).toContain('<heading');
        undoKey();
        expect(json()).toMatchObject(PLAIN);
        expect(shared()).not.toContain('<heading');
        expect(shared()).toContain('# Weekly plan');
        undoKey();
        expect(json()).toMatchObject(EMPTY);
        expect(shared()).not.toContain('Weekly plan');
      },
    );

    it.each(WHEN)('offers Undo when Markdown loads %s, which leaves the text as pasted for everyone', async (_, ms) => {
      loadsAfter(ms);
      await mountLive();

      pasteText(PASTED);
      await until(() => notice() === PASTED_NOTICE);
      noticeUndo()?.click();
      await until(() => notice() === 'Action undone.');
      expect(json()).toMatchObject(PLAIN);
      expect(shared()).not.toContain('<heading');
      undoKey();
      expect(json()).toMatchObject(EMPTY);
    });

    it("takes its structure where the paste is once loaded, after a collaborator's block put in before it meanwhile", async () => {
      const loading = deferred<EditorMarkdown>();
      loader.mockReturnValue(loading.promise);
      await mountLive();

      pasteText(PASTED);
      await until(() => loader.mock.calls.length === 1);
      collaborator((_, note) => {
        const block = new XmlElement('paragraph');
        block.insert(0, [new XmlText('From a colleague')]);
        note.insert(0, [block]);
      });
      expect(json()).toMatchObject(doc(p('From a colleague'), ...(PLAIN.content ?? [])));
      loading.resolve(markdown);
      await until(() => notice() === PASTED_NOTICE);
      expect(json()).toMatchObject(doc(p('From a colleague'), ...(STRUCTURE.content ?? [])));
      expect(shared()).toContain('<heading');

      // One step: the structure alone, the collaborator's block kept.
      undoKey();
      expect(json()).toMatchObject(doc(p('From a colleague'), ...(PLAIN.content ?? [])));
      expect(shared()).toContain('From a colleague');
      expect(shared()).not.toContain('<heading');
    });

    it('leaves the note as pasted for everyone when the editor is torn down before its Markdown loads', async () => {
      const loading = deferred<EditorMarkdown>();
      loader.mockReturnValue(loading.promise);
      await mountLive();

      pasteText(PASTED);
      await until(() => loader.mock.calls.length === 1);
      mounted?.destroy();
      mounted = null;
      loading.resolve(markdown);
      await settled();
      expect(shared()).toContain('# Weekly plan');
      expect(shared()).not.toContain('<heading');
    });
    const textOf = (block: XmlElement | undefined) => block?.get(0) as XmlText;

    it.each<[string, string, string, (blocks: XmlElement[]) => void, JSONContent]>([
      [
        'to a pasted line',
        '',
        PASTED,
        (blocks) => textOf(blocks[1]).insert(2, 'x'),
        doc(p('# Weekly plan'), p('- xWrite the report'), p('- Call the bank')),
      ],
      [
        'to the line it was pasted into, before it',
        'See ',
        '[the guide](https://example.com/guide)',
        (blocks) => textOf(blocks[0]).insert(0, 'Re: '),
        // As pasted, the address linked as the editor links one in any text.
        doc({
          type: 'paragraph',
          content: [
            t('Re: See [the guide]('),
            linked('https://example.com/guide', 'https://example.com/guide'),
            t(')'),
          ],
        }),
      ],
    ])(
      "stays as pasted, and says nothing, when a collaborator's change %s comes in before it loaded",
      async (_, typed, text, change, after) => {
        const loading = deferred<EditorMarkdown>();
        loader.mockReturnValue(loading.promise);
        await mount({
          collaboration: collaborationExtensions({
            doc: ydoc,
            field: 'zdoc',
            provider: { awareness },
            user: { id: 'an', name: 'An', color: '#0a7cff' },
          }),
        });
        if (typed) {
          editor().commands.insertContent(typed);
        }

        pasteText(text);
        await until(() => loader.mock.calls.length === 1);
        collaborator(change);
        loading.resolve(markdown);
        await settled();
        expect(json()).toMatchObject(after);
        expect(notice()).toBe('');
        // Nothing doubled, here or for everyone.
        const once = text.includes('guide') ? 'the guide' : 'Write the report';
        expect(editor().getText().split(once)).toHaveLength(2);
        expect(shared().split(once)).toHaveLength(2);
      },
    );
  });
});

describe('a note as Markdown, behind More options', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let loader: Mock<() => Promise<EditorMarkdown>>;
  let writeText: Mock<(text: string) => Promise<void>>;

  const chip = (kind: string, id: string, label: string): JSONContent => ({
    type: 'mention',
    attrs: { kind, id, label },
  });
  const NOTE = doc(heading(1, 'Weekly plan: Q1/Q2?'), {
    type: 'paragraph',
    content: [t('Ask '), chip('user', '42', 'Ann'), t(' by '), chip('date', '2026-12-15', '15 Dec')],
  });
  /** The note as the exports write it: each chip as its text. */
  const written = () => markdown.docToMarkdown(mounted?.handle?.getJSON() ?? EMPTY, { chips: 'text' });
  const FILE_NAME = 'Weekly plan Q1 Q2.md';
  const COPIED = 'Copied as Markdown.';
  const PREPARING = 'Preparing Markdown… Try again in a moment.';

  const surface = () => element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror');
  // The sheets open in <body>, outside the editor's element, and so does the dock by touch.
  const button = (label: string) => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const sheet = (selector: string) => document.body.querySelector<HTMLElement>(selector);
  const notice = () => element.querySelector('.zre__notice')?.textContent;

  const mount = async (props: RichEditorProps = {}, host: EditorHost = {}) => {
    mounted = mountEditor(element, { defaultValue: NOTE, host: { markdown: loader, ...host }, ...props });
    await until(() => Boolean(mounted?.handle) && surface() !== null);
  };
  /** The entries of More options, by id: none when the dock offers no More options at all. */
  const moreEntries = async (): Promise<string[]> => {
    await until(() => button('Undo') !== null);
    const more = button('More options');
    if (!more) {
      return [];
    }
    more.click();
    await until(() => sheet('.zre-sheet__item') !== null);

    return [...document.body.querySelectorAll<HTMLElement>('.zre-sheet__item')].map(
      (item) => item.dataset['item'] ?? '',
    );
  };
  /** More options opened, what it preloads in, and an entry chosen. */
  const choose = async (id: string) => {
    expect(await moreEntries()).toContain(id);
    await settled();
    sheet(`[data-item="${id}"]`)?.click();
  };

  beforeAll(async () => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
    await import('./editor/markdown-actions.js');
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    loader = vi.fn(() => Promise.resolve(markdown));
    writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    document.body.querySelectorAll('.zre-sheet').forEach((left) => left.remove());
    Reflect.deleteProperty(navigator, 'clipboard');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('is a tool of notes alone', () => {
    const offered = Object.fromEntries(
      Object.entries(PROFILE_TOOLS).map(([profile, tools]) => [profile, tools.markdown]),
    );

    expect(offered).toEqual({ comment: false, description: false, note: true });
  });

  it.each<[string, RichEditorProfile, boolean, string[]]>([
    ["a note, with the host's Markdown", 'note', true, ['markdown-copy', 'markdown-download']],
    ['a note, without it', 'note', false, []],
    ["a comment, with the host's Markdown", 'comment', true, []],
    ["a description, with the host's Markdown", 'description', true, []],
  ])('is offered in More options on %s', async (_, profile, lent, entries) => {
    mounted = mountEditor(element, { defaultValue: NOTE, profile, host: lent ? { markdown: loader } : {} });

    expect((await moreEntries()).filter((id) => id.startsWith('markdown-'))).toEqual(entries);
  });

  it('comes after Find and the outline, and before Version history, with the shortcuts last', async () => {
    const history: HistoryProvider = { list: () => Promise.resolve([]), load: () => Promise.resolve(EMPTY) };
    await mount({}, { history });

    expect(await moreEntries()).toEqual([
      'find',
      'outline',
      'markdown-copy',
      'markdown-download',
      'history',
      'shortcuts',
    ]);
  });

  it('copies the note as Markdown inside the tap, each chip as its text, and says so', async () => {
    await mount();
    expect(await moreEntries()).toContain('markdown-copy');
    // What More options started loading as it opened is in by the time an entry is chosen.
    await settled();
    expect(surface()?.contains(document.activeElement)).toBe(false);

    sheet('[data-item="markdown-copy"]')?.click();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(written());
    expect(written()).toBe('# Weekly plan: Q1/Q2?\n\nAsk @Ann by 15 Dec');
    await until(() => notice() === COPIED);
    // With a mouse, the editor takes focus back, as when More options closes.
    await until(() => document.activeElement === surface());
  });

  it.each<[string, () => Promise<void>]>([
    ['refuses', () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'))],
    ['is cancelled', () => Promise.reject(new DOMException('The request was aborted.', 'AbortError'))],
    [
      'is not there',
      () => {
        throw new TypeError("Cannot read properties of undefined (reading 'writeText')");
      },
    ],
  ])("says it couldn't copy when the clipboard %s", async (_, write) => {
    writeText.mockImplementation(write);
    await mount();

    await choose('markdown-copy');
    await until(() => notice() === "Couldn't copy as Markdown.");
  });

  describe('chosen before Markdown is in', () => {
    /** What a ClipboardItem holds: a promise of each type's data, as the page gives it. */
    interface Item {
      data: Record<string, Promise<Blob>>;
    }
    let items: Item[];
    let write: Mock<(items: Item[]) => Promise<void>>;

    /** A clipboard that takes an item whose text is still to come, as it is written inside the tap. */
    const lendClipboardItem = () => {
      items = [];
      vi.stubGlobal(
        'ClipboardItem',
        class {
          constructor(readonly data: Record<string, Promise<Blob>>) {
            items.push(this);
          }
        },
      );
      write = vi.fn(async ([item]: Item[]) => {
        await item?.data['text/plain'];
      });
      Object.defineProperty(navigator, 'clipboard', { value: { writeText, write }, configurable: true });
    };

    it('copies the note, the clipboard written inside the tap with the text to come', async () => {
      const loading = deferred<EditorMarkdown>();
      loader.mockReturnValue(loading.promise);
      lendClipboardItem();
      await mount();

      expect(await moreEntries()).toContain('markdown-copy');
      sheet('[data-item="markdown-copy"]')?.click();
      expect(write).toHaveBeenCalledOnce();
      loading.resolve(markdown);
      await until(() => notice() === COPIED);
      expect(await (await items[0]?.data['text/plain'])?.text()).toBe(written());
      expect(writeText).not.toHaveBeenCalled();
    });

    it("says Markdown couldn't load, not that the copy failed, when its load fails after Copy", async () => {
      const loading = deferred<EditorMarkdown>();
      loader.mockReturnValue(loading.promise);
      lendClipboardItem();
      await mount();

      expect(await moreEntries()).toContain('markdown-copy');
      sheet('[data-item="markdown-copy"]')?.click();
      loading.reject(new Error('offline'));
      await until(() => notice() === "Couldn't load Markdown. Check your connection and try again.");
      await settled();
      expect(notice()).toBe("Couldn't load Markdown. Check your connection and try again.");
    });

    it.each<[string, () => Promise<void>]>([
      ['refuses the item', () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'))],
      [
        'throws as it is written',
        () => {
          throw new TypeError('Illegal invocation');
        },
      ],
    ])("says it couldn't copy, once Markdown is in, when the clipboard %s", async (_, refuse) => {
      const loading = deferred<EditorMarkdown>();
      loader.mockReturnValue(loading.promise);
      lendClipboardItem();
      write.mockImplementation(refuse);
      await mount();

      expect(await moreEntries()).toContain('markdown-copy');
      sheet('[data-item="markdown-copy"]')?.click();
      expect(write).toHaveBeenCalledOnce();
      await settled();
      // Nothing is said until Markdown is in, whatever the clipboard did.
      expect(notice()).toBe('');
      loading.resolve(markdown);
      await until(() => notice() === "Couldn't copy as Markdown.");
      expect(writeText).not.toHaveBeenCalled();
    });

    it.each<[string, string, () => void]>([
      ['Download', 'markdown-download', () => undefined],
      ['Download, where the clipboard takes text still to come', 'markdown-download', lendClipboardItem],
      ['Copy, where the clipboard takes no text still to come', 'markdown-copy', () => undefined],
      [
        'Copy, where the clipboard writes items but there is no ClipboardItem to make one',
        'markdown-copy',
        () => {
          Object.defineProperty(navigator, 'clipboard', { value: { writeText, write: vi.fn() }, configurable: true });
        },
      ],
    ])('says to try again in a moment when %s is chosen, and does nothing more', async (_, id, clipboard) => {
      const loading = deferred<EditorMarkdown>();
      loader.mockReturnValue(loading.promise);
      items = [];
      clipboard();
      await mount();

      expect(await moreEntries()).toContain(id);
      sheet(`[data-item="${id}"]`)?.click();
      await until(() => notice() === PREPARING);
      loading.resolve(markdown);
      await settled();
      expect(notice()).toBe(PREPARING);
      expect(writeText).not.toHaveBeenCalled();
      // Nor was the clipboard given an item with the text to come.
      expect(items).toEqual([]);
    });
  });

  describe('downloaded, with a mouse', () => {
    let saved: { name: string; href: string; blob: Blob | null }[];
    let blobs: Blob[];

    beforeEach(() => {
      saved = [];
      blobs = [];
      // jsdom has no object URLs, and follows no download link.
      URL.createObjectURL = vi.fn((blob: Blob) => {
        blobs.push(blob);

        return `blob:note-${blobs.length}`;
      });
      URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        saved.push({ name: this.download, href: this.href, blob: blobs.at(-1) ?? null });
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(URL, 'createObjectURL');
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    });

    it('is a Markdown file named after its first heading, and says nothing more', async () => {
      await mount();

      await choose('markdown-download');
      expect(saved.map(({ name, href }) => ({ name, href }))).toEqual([{ name: FILE_NAME, href: 'blob:note-1' }]);
      expect(saved[0]?.blob?.type).toBe('text/markdown');
      expect(await saved[0]?.blob?.text()).toBe(written());
      await settled();
      expect(notice()).toBe('');
      expect(writeText).not.toHaveBeenCalled();
    });

    it("lets the file's address go once the browser has had time to read it, not before", async () => {
      const timers = vi.spyOn(window, 'setTimeout');
      await mount();

      await choose('markdown-download');
      expect(saved.map(({ href }) => href)).toEqual(['blob:note-1']);
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      // The download's own timer: the only one of seconds, as a browser may start reading the file late.
      const later = timers.mock.calls.filter(([, delay]) => (delay ?? 0) >= 10_000);
      expect(later).toHaveLength(1);
      (later[0]?.[0] as () => void)();
      expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:note-1');
    });

    it("lets the file's address go when the browser refuses the download too, and says it failed", async () => {
      const timers = vi.spyOn(window, 'setTimeout');
      vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(() => {
        throw new Error('Downloads are blocked.');
      });
      await mount();

      await choose('markdown-download');
      await until(() => notice() === "Couldn't download the Markdown file.");
      const later = timers.mock.calls.filter(([, delay]) => (delay ?? 0) >= 10_000);
      expect(later).toHaveLength(1);
      (later[0]?.[0] as () => void)();
      expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:note-1');
    });

    it("goes to the host's saveFile where it lends one, which then saves it", async () => {
      const saveFile = vi.fn<(file: EditorTextFile) => Promise<void>>(() => Promise.resolve());
      await mount({}, { saveFile });

      await choose('markdown-download');
      expect(saveFile).toHaveBeenCalledExactlyOnceWith({ name: FILE_NAME, type: 'text/markdown', text: written() });
      expect(saved).toEqual([]);
      await settled();
      expect(notice()).toBe('');
    });

    it.each<[string, unknown, string]>([
      ['cancelled, says nothing', new DOMException('Cancelled.', 'AbortError'), ''],
      ['failed, says so', new Error('disk full'), "Couldn't download the Markdown file."],
    ])('saved by the host and %s', async (_, error, said) => {
      const saveFile = vi.fn<(file: EditorTextFile) => Promise<void>>(() => Promise.reject(error));
      await mount({}, { saveFile });

      await choose('markdown-download');
      expect(saveFile).toHaveBeenCalledOnce();
      await settled();
      expect(notice()).toBe(said);
    });
  });

  describe('shared, by touch', () => {
    let share: Mock<(data: ShareData) => Promise<void>> | null;
    let canShare: Mock<(data: ShareData) => boolean> | null;

    beforeEach(() => {
      vi.spyOn(window, 'matchMedia').mockImplementation(
        (query: string) =>
          ({
            matches: query === '(pointer: coarse)',
            media: query,
            onchange: null,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            addListener: () => undefined,
            removeListener: () => undefined,
            dispatchEvent: () => false,
          }) as MediaQueryList,
      );
      share = vi.fn<(data: ShareData) => Promise<void>>(() => Promise.resolve());
      canShare = vi.fn<(data: ShareData) => boolean>(() => true);
    });

    afterEach(() => {
      Reflect.deleteProperty(navigator, 'share');
      Reflect.deleteProperty(navigator, 'canShare');
    });

    /** The system's share sheet, as far as this browser has one. */
    const lend = () => {
      if (share) {
        Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      }
      if (canShare) {
        Object.defineProperty(navigator, 'canShare', { value: canShare, configurable: true });
      }
    };
    /** On a phone, the dock is there while the editor has focus. */
    const mountByTouch = async (host: EditorHost = {}) => {
      lend();
      await mount({}, host);
      mounted?.handle?.focus();
      await until(() => button('More options') !== null);
    };

    it('is offered in place of Download, and shares the file where the share sheet takes one', async () => {
      await mountByTouch();
      // In the same place as with a mouse, after Find, the outline and Info (on touch only); the typing tips last.
      expect(await moreEntries()).toEqual([
        'find',
        'outline',
        'info',
        'markdown-copy',
        'markdown-share',
        'typing-tips',
      ]);
      await settled();

      sheet('[data-item="markdown-share"]')?.click();
      expect(share).toHaveBeenCalledOnce();
      const data = share?.mock.calls[0]?.[0];
      expect(data?.title).toBe('Weekly plan Q1 Q2');
      expect(data?.files?.map((file) => [file.name, file.type])).toEqual([[FILE_NAME, 'text/markdown']]);
      expect(await data?.files?.[0]?.text()).toBe(written());
      await settled();
      expect(notice()).toBe('');
      // By touch, the keyboard stays down: More options took the editor's focus, and nothing gives it back.
      expect(surface()?.contains(document.activeElement)).toBe(false);
    });

    it('shares the text where the share sheet takes no such file', async () => {
      canShare?.mockImplementation((data) => !data.files);
      await mountByTouch();

      await choose('markdown-share');
      expect(share).toHaveBeenCalledExactlyOnceWith({ title: 'Weekly plan Q1 Q2', text: written() });
    });

    it('says nothing when the person cancels the share, and says so when it fails', async () => {
      share?.mockRejectedValueOnce(new DOMException('Share canceled.', 'AbortError'));
      share?.mockRejectedValueOnce(new DOMException('Not allowed.', 'NotAllowedError'));
      await mountByTouch();

      await choose('markdown-share');
      await settled();
      expect(notice()).toBe('');

      mounted?.handle?.focus();
      await choose('markdown-share');
      await until(() => notice() === "Couldn't share the Markdown file.");
      expect(share).toHaveBeenCalledTimes(2);
    });

    it('says to try again in a moment when Share is chosen before Markdown is in, and shares at the next tap', async () => {
      const loading = deferred<EditorMarkdown>();
      loader.mockReturnValue(loading.promise);
      await mountByTouch();

      expect(await moreEntries()).toContain('markdown-share');
      sheet('[data-item="markdown-share"]')?.click();
      await until(() => notice() === PREPARING);
      loading.resolve(markdown);
      await settled();
      expect(share).not.toHaveBeenCalled();
      expect(notice()).toBe(PREPARING);

      mounted?.handle?.focus();
      await choose('markdown-share');
      expect(share).toHaveBeenCalledOnce();
    });

    it('copies the text where there is no share sheet, and says so', async () => {
      share = null;
      canShare = null;
      await mountByTouch();

      await choose('markdown-share');
      expect(writeText).toHaveBeenCalledExactlyOnceWith(written());
      await until(() => notice() === COPIED);
    });

    it("goes to the host's saveFile where it lends one, and its share sheet is not asked", async () => {
      const saveFile = vi.fn<(file: EditorTextFile) => Promise<void>>(() =>
        Promise.reject(new DOMException('Cancelled.', 'AbortError')),
      );
      await mountByTouch({ saveFile });

      await choose('markdown-share');
      expect(saveFile).toHaveBeenCalledExactlyOnceWith({ name: FILE_NAME, type: 'text/markdown', text: written() });
      expect(share).not.toHaveBeenCalled();
      await settled();
      expect(notice()).toBe('');
    });
  });

  it("says so when the host's Markdown cannot load, and loads it on the next choice", async () => {
    // Asked for twice: as More options opens, and again as Copy is chosen.
    loader.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    loader.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    await mount();

    await choose('markdown-copy');
    await until(() => notice() === "Couldn't load Markdown. Check your connection and try again.");
    expect(writeText).not.toHaveBeenCalled();

    await choose('markdown-copy');
    await until(() => notice() === COPIED);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(written());
  });
});
