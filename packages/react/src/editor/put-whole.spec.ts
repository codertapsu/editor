import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

import { WholePaste } from './put-whole.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const item = (type: string, ...content: JSONContent[]): JSONContent => ({
  type,
  ...(content.length > 0 && { content }),
});
const p = (value = ''): JSONContent => item('paragraph', ...(value ? [text(value)] : []));
const line = (type: string, value: string): JSONContent => item(type, ...(value ? [text(value)] : []));
const section = (open: boolean, title: string): JSONContent => ({
  ...item('details', line('detailsSummary', title), item('detailsContent', p('Body'))),
  attrs: { open },
});
const image: JSONContent = { type: 'image', attrs: { src: 'https://cdn.example.com/a.png', alt: 'a' } };
const video: JSONContent = { type: 'video', attrs: { src: 'https://cdn.example.com/a.mp4' } };
const list = item('bulletList', item('listItem', p('One')), item('listItem', p('Two')));
const row = (...cells: string[]): JSONContent => item('tableRow', ...cells.map((cell) => item('tableCell', p(cell))));
const table = item('table', row('A', 'B'));

describe('blocks put where only a line or a picture may stand', () => {
  let editor: Editor;

  beforeAll(() => {
    // jsdom has neither.
    vi.stubGlobal('ClipboardEvent', Event);
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
  });

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), WholePaste],
      content: { type: 'doc', content },
    });
  };
  /** The place of `words`, or of the first empty line, and `offset` characters on. */
  const at = (words: string, offset = 0): number => {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === words) {
        found = pos + 1 + offset;
      }
    });

    return found;
  };
  const caret = (from: number, to = from) =>
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
  /** What the clipboard holds after a copy of `content`, or of a part of it, with the blocks around that as ProseMirror copies them. */
  const copied = (content: JSONContent[], from = 0, to = Infinity): string => {
    const doc = editor.schema.nodeFromJSON({ type: 'doc', content });

    return editor.view.serializeForClipboard(doc.slice(from, Math.min(to, doc.content.size), true)).dom.innerHTML;
  };
  const paste = (...content: JSONContent[]) => editor.view.pasteHTML(copied(content));
  const outline = (node: ProseMirrorNode = editor.state.doc): unknown =>
    node.isTextblock
      ? `${node.type.name}: ${node.textContent}`
      : node.childCount > 0
        ? { [node.type.name]: node.children.map(outline) }
        : node.type.name;
  const where = () => {
    const { $from } = editor.state.selection;

    return `${$from.parent.type.name}: ${$from.parent.textContent}@${$from.parentOffset}`;
  };
  const LIST = { bulletList: [{ listItem: ['paragraph: One'] }, { listItem: ['paragraph: Two'] }] };
  const TABLE = { table: [{ tableRow: [{ tableCell: ['paragraph: A'] }, { tableCell: ['paragraph: B'] }] }] };

  it.each<[string, JSONContent, string, (title: string, ...under: unknown[]) => unknown[]]>([
    [
      'a tab',
      item('tabs', item('tab', line('tabTitle', 'Title'), p('Body')), item('tab', line('tabTitle', 'Next'), p('Rest'))),
      'tabTitle',
      (title, ...under) => [
        { tabs: [{ tab: [title, ...under, 'paragraph: Body'] }, { tab: ['tabTitle: Next', 'paragraph: Rest'] }] },
        'paragraph: End',
      ],
    ],
    [
      'a step',
      item('steps', item('step', line('stepTitle', 'Title'), p('Body'))),
      'stepTitle',
      (title, ...under) => [{ steps: [{ step: [title, ...under, 'paragraph: Body'] }] }, 'paragraph: End'],
    ],
    [
      'an open section',
      section(true, 'Title'),
      'detailsSummary',
      (title, ...under) => [{ details: [title, { detailsContent: [...under, 'paragraph: Body'] }] }, 'paragraph: End'],
    ],
    [
      'a closed section, under which they go',
      section(false, 'Title'),
      'detailsSummary',
      (title, ...under) => [{ details: [title, { detailsContent: ['paragraph: Body'] }] }, ...under, 'paragraph: End'],
    ],
  ])('in the title of %s: the first line joins it, the rest goes under it', (_of, block, type, expected) => {
    create(block, p('End'));
    caret(at('Title', 2));
    paste(p('One'), image, p('Two'), video);
    expect(outline()).toEqual({ doc: expected(`${type}: TiOnetle`, 'image', 'paragraph: Two', 'video') });
    editor.state.doc.check();

    // One step to undo, which takes all of it back.
    editor.commands.undo();
    expect(outline()).toEqual({ doc: expected(`${type}: Title`) });

    // Nothing of it is a line: all goes under the title, and what was selected goes.
    caret(at('Title', 1), at('Title', 4));
    paste(list, table);
    expect(outline()).toEqual({ doc: expected(`${type}: Te`, LIST, TABLE) });
    expect(where()).toBe('paragraph: B@1');
  });

  it('a single line joins a title, whatever it was, with the caret after it', () => {
    create(section(true, 'Title'), p('End'));
    caret(at('Title', 2));
    paste({ ...line('heading', 'One'), attrs: { level: 1 } });

    expect(where()).toBe('detailsSummary: TiOnetle@5');
    expect(editor.state.doc.childCount).toBe(2);
  });

  it('a list copied from the middle of its first item gives the title that line, and keeps the rest', () => {
    create(item('steps', item('step', line('stepTitle', ''), p('Body'))), p('End'));
    caret(at(''));
    // From the "n" of "One" to the end of "Two".
    editor.view.pasteHTML(copied([list], 4, 13));

    expect(outline()).toEqual({
      doc: [
        {
          steps: [{ step: ['stepTitle: ne', { bulletList: [{ listItem: ['paragraph: Two'] }] }, 'paragraph: Body'] }],
        },
        'paragraph: End',
      ],
    });
  });

  it('a table copied from the middle of a cell stays whole', () => {
    create(item('steps', item('step', line('stepTitle', 'Title'), p('Body'))), p('End'));
    caret(at('Title', 5));
    // From the "e" of "Cell" to the "A" of "After".
    editor.view.pasteHTML(copied([item('table', row('Cell', 'B')), p('After')], 5, 19));

    expect(outline()).toEqual({
      doc: [
        {
          steps: [
            {
              step: [
                'stepTitle: Title',
                { table: [{ tableRow: [{ tableCell: ['paragraph: ell'] }, { tableCell: ['paragraph: B'] }] }] },
                'paragraph: A',
                'paragraph: Body',
              ],
            },
          ],
        },
        'paragraph: End',
      ],
    });
  });

  it('in an image slider: lines and pictures are slides, and one that may not be takes them all after the slider', () => {
    create(item('callout', item('carousel', image, p('Slide'))), p('End'));
    caret(at('Slide', 2));
    paste(p('One'), image);
    expect(outline()).toEqual({
      doc: [
        { callout: [{ carousel: ['image', 'paragraph: Sl', 'paragraph: One', 'image', 'paragraph: ide'] }] },
        'paragraph: End',
      ],
    });

    editor.commands.undo();
    caret(at('Slide', 2));
    paste(p('One'), video);
    expect(outline()).toEqual({
      doc: [{ callout: [{ carousel: ['image', 'paragraph: Slide'] }, 'paragraph: One', 'video'] }, 'paragraph: End'],
    });

    editor.commands.undo();
    caret(at('Slide', 2));
    paste({ ...line('heading', 'One'), attrs: { level: 1 } });
    expect(outline()).toEqual({
      doc: [{ callout: [{ carousel: ['image', 'paragraph: SlOneide'] }] }, 'paragraph: End'],
    });
  });

  it('a slide selected whole stays, what may not be one going after the slider', () => {
    create(item('carousel', image, image), p('End'));
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)));
    paste(video);

    expect(outline()).toEqual({ doc: [{ carousel: ['image', 'image'] }, 'video', 'paragraph: End'] });
  });

  it("anywhere else, and for words alone, the paste is ProseMirror's own", () => {
    create(p('Line'), section(true, 'Title'), p('End'));
    caret(at('Line', 2));
    paste(list);
    expect(outline()).toMatchObject({ doc: ['paragraph: Li', LIST, 'paragraph: ne', {}, 'paragraph: End'] });

    caret(at('Title', 2));
    editor.view.pasteText('One');
    expect(where()).toBe('detailsSummary: TiOnetle@5');
  });
});
