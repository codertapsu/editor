import { createSchemaExtensions } from '@codertapsu/editor-core';
import { plainText } from '@codertapsu/editor-render';
import { type CommandProps, Editor, type JSONContent } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

import {
  contentsAt,
  contentsState,
  deleteContents,
  documentHeadings,
  headingTarget,
  insertContents,
  setContentsAttrs,
} from './contents.js';
import { withContentsView } from './contents-view.js';
import { KeepSelectedMedia } from './media-keep.js';
import { SelectMediaOnTap } from './media-select.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const heading = (level: number, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: value ? [text(value)] : [],
});
const contents = (attrs: Record<string, unknown> = {}): JSONContent => ({ type: 'tableOfContents', attrs });
const WORDS = { title: 'Mục lục', empty: 'Các tiêu đề bạn thêm sẽ hiện ở đây.' };

describe('tables of contents', () => {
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
      extensions: [
        ...createSchemaExtensions({ extend: { tableOfContents: (toc) => withContentsView(toc, () => WORDS) } }),
        SelectMediaOnTap,
        KeepSelectedMedia,
      ],
      content: { type: 'doc', content },
    });
  };
  const run = (command: (state: CommandProps['state'], dispatch: CommandProps['dispatch']) => boolean) =>
    editor.commands.command(({ state, dispatch }: CommandProps) => command(state, dispatch));
  const view = () => editor.view.dom.querySelector('.zre-contents') as HTMLElement;
  const entries = () =>
    Array.from(view().querySelectorAll<HTMLElement>('.zdoc-toc__entry'), (entry) => entry.textContent);
  const selectContents = () => {
    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.type.name === 'tableOfContents') {
        at = pos;
      }
      return at < 0;
    });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
    return at;
  };
  /** The position `offset` characters into the textblock reading `value`. */
  const at = (value: string, offset = 0): number => {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === value) {
        found = pos + 1 + offset;
      }
      return found < 0;
    });
    return found;
  };

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('lists every heading in order, as the read view does: its level, its text and where it starts', () => {
    create(
      heading(1, 'Mở đầu'),
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [text('Gửi '), { type: 'mention', attrs: { id: 'u1', label: 'An' } }],
      },
      {
        type: 'details',
        content: [
          { type: 'detailsSummary', content: [text('Thêm')] },
          { type: 'detailsContent', content: [heading(3, 'Trong mục')] },
        ],
      },
      p('Sau'),
    );

    expect(documentHeadings(editor.state.doc).map(({ level, text: value }) => `${level} ${value}`)).toEqual([
      '1 Mở đầu',
      '2 Gửi @An',
      '3 Trong mục',
    ]);
  });

  it('says the chips in a heading as the read view’s contents do, as chipAsText says them', () => {
    const content: JSONContent[] = [
      text('Ask '),
      { type: 'mention', attrs: { kind: 'task', id: 't-1', label: 'Fix the build' } },
      text(' by '),
      { type: 'mention', attrs: { kind: 'date', id: '2026-12-15', label: '' } },
      text(' with '),
      { type: 'mention', attrs: { kind: 'user', id: 'u-1', label: '' } },
    ];
    create({ type: 'heading', attrs: { level: 2 }, content });

    const [listed] = documentHeadings(editor.state.doc);
    expect(listed?.text).toBe('Ask Fix the build by 2026-12-15 with @u-1');
    expect(listed?.text).toBe(plainText(content).trim());
  });

  it('goes to a heading’s start, or to the end of the title of the closed section it is in', () => {
    create(
      heading(1, 'Mở đầu'),
      {
        type: 'details',
        attrs: { open: false },
        content: [
          { type: 'detailsSummary', content: [text('Thêm')] },
          { type: 'detailsContent', content: [heading(2, 'Trong mục')] },
        ],
      },
      p('Sau'),
    );

    expect(headingTarget(editor.state.doc, 0)).toBe(at('Mở đầu'));
    expect(headingTarget(editor.state.doc, 1)).toBe(at('Thêm', 4));
    expect(headingTarget(editor.state.doc, 2)).toBeNull();
  });

  it('draws the headings as the read view does: nested, numbered when it says so, titled', () => {
    create(contents({ numbered: true }), heading(1, 'Một'), heading(2, 'Hai'), heading(3, ''), heading(1, 'Ba'), p());

    expect(view().contentEditable).toBe('false');
    const nav = view().querySelector('nav') as HTMLElement;
    expect(nav.className).toBe('zdoc-toc zdoc-toc--numbered');
    expect(nav.getAttribute('aria-label')).toBe('Mục lục');
    expect(entries()).toEqual(['Một', 'Hai', 'Ba']);
    // Nested by level; a heading without text left out but keeping its place.
    expect(nav.querySelector('.zdoc-toc__list .zdoc-toc__list .zdoc-toc__entry')?.textContent).toBe('Hai');
    expect(
      Array.from(nav.querySelectorAll<HTMLElement>('.zdoc-toc__entry'), (entry) => entry.dataset['heading']),
    ).toEqual(['0', '1', '3']);
    // No Tab stop in the editor.
    expect((nav.querySelector('.zdoc-toc__entry') as HTMLButtonElement).tabIndex).toBe(-1);
  });

  it('draws its own title, its depth, a foldable list, and what an empty one says', () => {
    create(contents({ title: 'Nội dung', depth: 1, collapsible: true }), heading(1, 'Một'), heading(2, 'Hai'), p());
    expect(view().querySelector('summary.zdoc-toc__title')?.textContent).toBe('Nội dung');
    expect(entries()).toEqual(['Một']);
    editor.destroy();

    create(contents(), p('Chưa có tiêu đề'));
    expect(view().querySelector('.zre-contents__empty')?.textContent).toBe(WORDS.empty);
    expect(view().querySelector('.zdoc-toc__title')?.textContent).toBe('Mục lục');
  });

  it('follows the headings as they change, and leaves its DOM alone when nothing it shows does', () => {
    create(contents(), heading(1, 'Một'), p('Văn bản'));
    const before = view().querySelector('nav');

    editor.chain().setTextSelection(at('Văn bản', 7)).insertContent(' thêm').run();
    expect(view().querySelector('nav')).toBe(before);

    editor.chain().setTextSelection(at('Một', 3)).insertContent(' hai').run();
    expect(entries()).toEqual(['Một hai']);
    expect(view().querySelector('nav')).not.toBe(before);
  });

  it('moves the caret to a heading from an entry, never changing the document', () => {
    create(contents(), p('Đầu'), heading(1, 'Một'), heading(2, 'Hai'), p('Sau'));
    const before = editor.state.doc;

    (view().querySelectorAll('.zdoc-toc__entry')[1] as HTMLElement).click();

    expect(editor.state.doc).toBe(before);
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(editor.state.selection.from).toBe(at('Hai'));
  });

  it('inserts on an empty line in one undo step, the caret on a line after it', () => {
    create(p('Trước'), p(), p('Sau'));
    editor.commands.setTextSelection(at('', 0));
    insertContents(editor.chain().focus()).run();

    const types = (editor.getJSON() as JSONContent).content?.map((node) => node.type);
    expect(types).toEqual(['paragraph', 'tableOfContents', 'paragraph', 'paragraph']);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(editor.state.selection.$from.parent.textContent).toBe('');
    editor.commands.undo();
    expect((editor.getJSON() as JSONContent).content?.map((node) => node.type)).toEqual([
      'paragraph',
      'paragraph',
      'paragraph',
    ]);
  });

  it('changes its settings in one undo step each, staying selected, and deletes it', () => {
    create(p('Trước'), contents(), heading(1, 'Một'));
    selectContents();
    expect(contentsState(editor.state)).toEqual({ title: null, depth: 3, numbered: false, collapsible: false });

    run(setContentsAttrs({ depth: 1, numbered: true }));
    run(setContentsAttrs({ title: 'Nội dung' }));
    expect(contentsState(editor.state)).toEqual({ title: 'Nội dung', depth: 1, numbered: true, collapsible: false });
    expect(contentsAt(editor.state)).not.toBeNull();
    expect(view().querySelector('.zdoc-toc__title')?.textContent).toBe('Nội dung');

    editor.commands.undo();
    expect(contentsState(editor.state)?.title).toBeNull();

    run(deleteContents);
    expect((editor.getJSON() as JSONContent).content?.some((node) => node.type === 'tableOfContents')).toBe(false);
  });

  it('is selected by a tap on its box, not on an entry, and kept from the letters typed then', () => {
    create(p('Trước'), contents(), heading(1, 'Một'), p('Sau'));
    const tap = (element: Element | null) =>
      element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    tap(view().querySelector('.zdoc-toc__title'));
    expect(contentsAt(editor.state)).not.toBeNull();

    // Typing goes on a line after it; the contents stays.
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
    const types = (editor.getJSON() as JSONContent).content?.map((node) => node.type);
    expect(types).toEqual(['paragraph', 'tableOfContents', 'paragraph', 'heading', 'paragraph']);
  });
});
