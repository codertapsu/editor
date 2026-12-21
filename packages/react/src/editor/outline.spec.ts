import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import { documentHeadings } from './contents.js';
import { sameHeadings } from '../use-outline.js';

import { currentHeading, headingPlace, outlineEntries } from './outline.js';
import { TabsView } from './tabs.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const heading = (level: number, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: value ? [text(value)] : [],
});
const section = (open: boolean, title: string, ...content: JSONContent[]): JSONContent => ({
  type: 'details',
  attrs: { open },
  content: [
    { type: 'detailsSummary', content: [text(title)] },
    { type: 'detailsContent', content },
  ],
});
const tab = (title: string, ...panel: JSONContent[]): JSONContent => ({
  type: 'tab',
  content: [{ type: 'tabTitle', content: title ? [text(title)] : [] }, ...panel],
});
const tabs = (...items: JSONContent[]): JSONContent => ({ type: 'tabs', content: items });

describe('the outline', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), TabsView],
      content: { type: 'doc', content },
    });
  };
  /** Where the heading reading `value` starts. */
  const headingAt = (value: string): number =>
    documentHeadings(editor.state.doc).find((found) => found.text === value)?.pos ?? -1;

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('lists the headings as a table of contents nests them, one with no text as untitled', () => {
    const headings = [
      { level: 1, text: 'Tour' },
      { level: 2, text: 'Lists' },
      { level: 3, text: '' },
      { level: 2, text: 'Tables' },
    ];
    const entries = outlineEntries(headings, 'Untitled heading');

    expect(entries).toEqual([
      {
        index: 0,
        level: 1,
        text: 'Tour',
        children: [
          {
            index: 1,
            level: 2,
            text: 'Lists',
            children: [{ index: 2, level: 3, text: 'Untitled heading', children: [] }],
          },
          { index: 3, level: 2, text: 'Tables', children: [] },
        ],
      },
    ]);
  });

  it('tells two readings apart only by a level or a text', () => {
    const one = [{ level: 1, text: 'A' }];

    expect(sameHeadings(one, [{ level: 1, text: 'A' }])).toBe(true);
    expect(sameHeadings(one, [{ level: 2, text: 'A' }])).toBe(false);
    expect(sameHeadings(one, [{ level: 1, text: 'B' }])).toBe(false);
    expect(sameHeadings(one, [])).toBe(false);
  });

  it('finds what hides a heading: each closed section around it, and the tab it is in', () => {
    create(
      heading(1, 'Top'),
      section(false, 'Outer', section(true, 'Open', section(false, 'Inner', heading(2, 'Folded')))),
      tabs(tab('One', p('a')), tab('Two', heading(2, 'Tabbed'))),
      p(),
    );
    const sections: number[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'details') {
        sections.push(pos);
      }
    });
    let tabsPos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'tabs') {
        tabsPos = pos;
      }
    });

    expect(headingPlace(editor.state.doc, 0)).toEqual({ pos: 0, closed: [], tabs: [] });
    // The open section between them is not one to open.
    expect(headingPlace(editor.state.doc, 1)).toEqual({
      pos: headingAt('Folded'),
      closed: [sections[0], sections[2]],
      tabs: [],
    });
    expect(headingPlace(editor.state.doc, 2)).toEqual({
      pos: headingAt('Tabbed'),
      closed: [],
      tabs: [{ pos: tabsPos, index: 1 }],
    });
    expect(headingPlace(editor.state.doc, 3)).toBeNull();
  });

  describe('where the reader is', () => {
    /** Draws each heading at `tops` (px from the window's top); null: hidden, no box. */
    const draw = (tops: readonly (number | null)[]) => {
      documentHeadings(editor.state.doc).forEach(({ pos }, index) => {
        const dom = editor.view.nodeDOM(pos) as HTMLElement;
        const top = tops[index];
        dom.getClientRects = () =>
          (top === null || top === undefined ? [] : [new DOMRect(0, top, 100, 20)]) as unknown as DOMRectList;
        dom.getBoundingClientRect = () => new DOMRect(0, top ?? 0, top === null ? 0 : 100, top === null ? 0 : 20);
      });
    };
    const positions = () => documentHeadings(editor.state.doc).map(({ pos }) => pos);

    it('is the heading the caret is in, with the caret', () => {
      create(heading(1, 'One'), p('text'), heading(2, 'Two'), p());
      draw([-300, -100]);
      editor.commands.setTextSelection(headingAt('Two') + 2);

      expect(currentHeading(editor.view, positions(), true)).toBe(1);
      editor.commands.setTextSelection(headingAt('One') + 1);
      expect(currentHeading(editor.view, positions(), true)).toBe(0);
    });

    it('is else the last heading drawn above the top of the window, never a hidden one', () => {
      create(heading(1, 'One'), p('text'), heading(2, 'Two'), p('more'), heading(2, 'Three'), p());
      editor.commands.setTextSelection(headingAt('Two') + 2);

      draw([-300, -10, 200]);
      // Without the caret, the scroll decides, wherever the caret is.
      expect(currentHeading(editor.view, positions(), false)).toBe(1);
      draw([-300, null, 200]);
      expect(currentHeading(editor.view, positions(), false)).toBe(0);
      draw([40, 300, 600]);
      expect(currentHeading(editor.view, positions(), false)).toBeNull();
      // The caret in a paragraph: the scroll decides there too.
      editor.commands.setTextSelection(headingAt('Two') + 6);
      draw([-300, -10, 200]);
      expect(currentHeading(editor.view, positions(), true)).toBe(1);
    });
  });
});
