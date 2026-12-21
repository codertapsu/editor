import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { NodeSelection, type Transaction } from '@tiptap/pm/state';

import type { SliderViewOptions } from '../models/slider-view-options.model.js';

import { CarouselView, deleteSlide, selectSlide } from './carousel.js';
import { deleting, slideDeleted } from './deleted.js';
import { languageChanged } from './language.js';
import { withSliderView } from './slider-view.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const image = (name: string): JSONContent => ({
  type: 'image',
  attrs: { src: `https://cdn.example.com/${name}.png`, alt: name },
});
const carousel = (...slides: JSONContent[]): JSONContent => ({
  type: 'carousel',
  attrs: { aspect: '4:3' },
  content: slides,
});
const DOC: JSONContent = { type: 'doc', content: [carousel(image('a'), p('Một'), image('b')), p('Sau')] };
// A live note's: its first line takes the caret a new editor starts with.
const LIVE: JSONContent = { type: 'doc', content: [p('Trước'), carousel(image('a'), p('Một'), image('b')), p('Sau')] };
const LIVE_CAROUSEL = 7;
const WORDS = {
  previous: 'Previous slide',
  next: 'Next slide',
  count: 'Slide {{ current }} of {{ total }}',
  addPicture: 'Add picture slide',
  addPictureShort: 'Add picture',
  changePicture: 'Change picture',
  deletePicture: 'Delete picture',
  deleteSlide: 'Delete slide',
  options: 'Image slider options',
};

/** Each carousel's slides in `editor`: "img:" and the picture's name, or the line's text, joined by "|". */
const slides = (editor: Editor): string[] =>
  ((editor.getJSON() as JSONContent).content ?? [])
    .filter((block) => block.type === 'carousel')
    .map((block) =>
      (block.content ?? [])
        .map((slide) => (slide.type === 'image' ? `img:${slide.attrs?.['alt']}` : (slide.content?.[0]?.text ?? '')))
        .join('|'),
    );
/** The position in the first line of text reading `value`, `offset` into it. */
const at = (editor: Editor, value: string, offset = 0): number => {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent === value) {
      found = pos + 1 + offset;
    }

    return found < 0;
  });

  return found;
};
const bar = (editor: Editor) => editor.view.dom.querySelector<HTMLElement>('.zre-slider > .zre-slider__bar');
const steps = (editor: Editor) =>
  Array.from(editor.view.dom.querySelectorAll<HTMLButtonElement>('.zre-slider__step')) as [
    HTMLButtonElement,
    HTMLButtonElement,
  ];
/** The bar's button named `name`: by its label, else its words. */
const button = (editor: Editor, name: string) =>
  Array.from(bar(editor)?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  );
const count = (editor: Editor) => {
  const [seen, heard] = Array.from(editor.view.dom.querySelectorAll('.zre-slider__count > span'));

  return `${seen?.textContent} (${heard?.textContent})`;
};
const transactions = (editor: Editor): Transaction[] => {
  const seen: Transaction[] = [];
  editor.on('transaction', ({ transaction }) => seen.push(transaction));

  return seen;
};

/**
 * The layout jsdom has none of: a strip 300 wide, its slides 250 wide, 8
 * apart, moved by its scroll; a swipe ends on a slide, scrollTo goes there.
 */
function layout(editor: Editor): { strip: HTMLElement; swipeTo: (index: number) => void; scrolls: number[] } {
  const strip = editor.view.dom.querySelector<HTMLElement>('div[data-type="carousel"]');
  if (!strip) {
    throw new Error('no strip');
  }
  let scrollLeft = 0;
  const scrolls: number[] = [];
  Object.defineProperty(strip, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = value;
    },
  });
  strip.scrollTo = ((options: ScrollToOptions) => {
    scrollLeft = options.left ?? scrollLeft;
    scrolls.push(scrollLeft);
    strip.dispatchEvent(new Event('scroll'));
  }) as typeof strip.scrollTo;
  strip.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
  const drawn = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = this.parentElement === strip ? Array.prototype.indexOf.call(strip.children, this) : -1;

    return index >= 0 ? new DOMRect(8 + index * 258 - scrollLeft, 0, 250, 200) : drawn.call(this);
  });

  return {
    strip,
    scrolls,
    swipeTo: (index: number) => {
      scrollLeft = index * 258;
      strip.dispatchEvent(new Event('scroll'));
    },
  };
}

describe("an image slider's view, and its bar on touch", () => {
  let editors: Editor[] = [];
  let calls: string[] = [];

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    editors.forEach((editor) => {
      editor.view.dom.parentElement?.remove();
      editor.destroy();
    });
    editors = [];
    calls = [];
  });

  /** Options whose actions say what they were asked, for the editor `editor()` gives. */
  const options = (overrides: Partial<SliderViewOptions> = {}): SliderViewOptions => ({
    words: () => WORDS,
    actions: () => ({
      addPicture: (pos, index) => calls.push(`addPicture ${pos} ${index}`),
      changePicture: (pos, index) => calls.push(`changePicture ${pos} ${index}`),
      deleteSlide: (pos, index) => calls.push(`deleteSlide ${pos} ${index}`),
      options: (pos, index) => calls.push(`options ${pos} ${index}`),
    }),
    offer: () => true,
    pictures: () => true,
    ...overrides,
  });

  function create(content: JSONContent = DOC, sliderOptions: SliderViewOptions = options()): Editor {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({ extend: { carousel: (node) => withSliderView(node, sliderOptions) } }),
        CarouselView,
      ],
      content,
    });
    editors.push(editor);

    return editor;
  }

  it('draws the strip as editor-core does, its bar beside it as an island, and adds nothing to the document', () => {
    const editor = create();

    const strip = editor.view.dom.querySelector('.zre-slider > div[data-type="carousel"]');
    expect(strip?.getAttribute('data-aspect')).toBe('4:3');
    expect(strip?.querySelectorAll(':scope > img, :scope > p')).toHaveLength(3);
    expect(bar(editor)?.getAttribute('contenteditable')).toBe('false');
    expect(count(editor)).toBe('1 / 3 (Slide 1 of 3)');
    expect(steps(editor).map((each) => [each.getAttribute('aria-label'), each.getAttribute('aria-disabled')])).toEqual([
      ['Previous slide', 'true'],
      ['Next slide', 'false'],
    ]);
    expect(button(editor, 'Add picture slide')?.textContent).toContain('Add picture');
    expect(button(editor, 'Change picture')?.hidden).toBe(false);
    expect(button(editor, 'Delete picture')).toBeDefined();
    expect(button(editor, 'Image slider options')).toBeDefined();
    expect(editor.state.doc.toJSON()).toEqual(editor.schema.nodeFromJSON(DOC).toJSON());
  });

  it("follows the strip's scroll once a swipe's glide ends: the count, the ends, the slide's own actions", () => {
    vi.useFakeTimers();
    const editor = create();
    const { swipeTo } = layout(editor);

    swipeTo(1);
    expect(count(editor)).toBe('1 / 3 (Slide 1 of 3)');
    vi.advanceTimersByTime(120);
    expect(count(editor)).toBe('2 / 3 (Slide 2 of 3)');
    // A slide of text: no picture to change, and its delete says so.
    expect(button(editor, 'Change picture')?.hidden).toBe(true);
    expect(button(editor, 'Delete slide')).toBeDefined();
    expect(steps(editor).map((each) => each.getAttribute('aria-disabled'))).toEqual(['false', 'false']);

    swipeTo(2);
    vi.advanceTimersByTime(120);
    expect(count(editor)).toBe('3 / 3 (Slide 3 of 3)');
    expect(steps(editor).map((each) => each.getAttribute('aria-disabled'))).toEqual(['false', 'true']);
    expect(button(editor, 'Change picture')?.hidden).toBe(false);
  });

  it('steps with ‹ and › to the slide before and after at once, never past an end, the document and selection as they were', () => {
    const editor = create();
    const { scrolls } = layout(editor);
    const seen = transactions(editor);
    const before = editor.state.doc;
    const selection = editor.state.selection;
    const [previous, next] = steps(editor);

    next.click();
    expect(count(editor)).toBe('2 / 3 (Slide 2 of 3)');
    next.click();
    expect(count(editor)).toBe('3 / 3 (Slide 3 of 3)');
    next.click();
    previous.click();
    expect(count(editor)).toBe('2 / 3 (Slide 2 of 3)');
    // Each to its slide's snap point: the third press, at the end, went nowhere.
    expect(scrolls).toHaveLength(3);
    expect(scrolls[0]).toBeLessThan(scrolls[1] ?? 0);

    expect(seen).toEqual([]);
    expect(editor.state.doc).toBe(before);
    expect(editor.state.selection.eq(selection)).toBe(true);
  });

  it('acts on the slide in view as laid out at the tap, the glide not yet over', () => {
    const editor = create({ type: 'doc', content: [p('Trước'), carousel(image('a'), p('Một'), image('b')), p('Sau')] });
    const { swipeTo } = layout(editor);
    const carouselPos = editor.state.doc.child(0).nodeSize;

    swipeTo(2);
    button(editor, 'Delete picture')?.click();
    expect(count(editor)).toBe('3 / 3 (Slide 3 of 3)');
    button(editor, 'Add picture slide')?.click();
    button(editor, 'Change picture')?.click();
    button(editor, 'Image slider options')?.click();

    expect(calls).toEqual([
      `deleteSlide ${carouselPos} 2`,
      `addPicture ${carouselPos} 2`,
      `changePicture ${carouselPos} 2`,
      `options ${carouselPos} 2`,
    ]);
  });

  it('keeps the focus where it is on a press: no caret moved, no keyboard', () => {
    const editor = create();
    editor.commands.setTextSelection(at(editor, 'Sau', 1));

    for (const control of Array.from(bar(editor)?.querySelectorAll('button') ?? [])) {
      for (const type of ['pointerdown', 'mousedown']) {
        const press = new Event(type, { bubbles: true, cancelable: true });
        control.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
      }
    }
    expect(editor.state.selection.from).toBe(at(editor, 'Sau', 1));
  });

  it('acts on nothing in an editor that cannot be edited now, or where the slides may not change now', () => {
    const editor = create();
    editor.setEditable(false);
    button(editor, 'Delete picture')?.click();
    expect(calls).toEqual([]);

    const fixed = create(DOC, options({ offer: () => false }));
    expect(fixed.view.dom.querySelector<HTMLElement>('.zre-slider__actions')?.hidden).toBe(true);
    button(fixed, 'Delete picture')?.click();
    expect(calls).toEqual([]);
  });

  it('offers no picture to pick where none may be, and acts on no such press, but still deletes a slide', () => {
    let pictures = false;
    const editor = create(
      { type: 'doc', content: [p('Trước'), carousel(image('a'), p('Một'), image('b')), p('Sau')] },
      options({ pictures: () => pictures }),
    );
    const carouselPos = editor.state.doc.child(0).nodeSize;

    expect([button(editor, 'Add picture slide')?.hidden, button(editor, 'Change picture')?.hidden]).toEqual([
      true,
      true,
    ]);
    button(editor, 'Add picture slide')?.click();
    button(editor, 'Change picture')?.click();
    expect(calls).toEqual([]);
    button(editor, 'Delete picture')?.click();
    expect(calls).toEqual([`deleteSlide ${carouselPos} 0`]);

    // Read again as the bar is drawn: on a language change, say.
    pictures = true;
    languageChanged(editor.view);
    expect([button(editor, 'Add picture slide')?.hidden, button(editor, 'Change picture')?.hidden]).toEqual([
      false,
      false,
    ]);
  });

  it('shows nothing to step through with one slide', () => {
    const editor = create({ type: 'doc', content: [carousel(image('a')), p('Sau')] });

    expect(editor.view.dom.querySelector<HTMLElement>('.zre-slider__nav')?.hidden).toBe(true);
    expect(button(editor, 'Delete picture')).toBeDefined();
  });

  it('only draws itself again on a change: the same view, its shape and count new, nothing dispatched of its own', () => {
    const editor = create();
    const slider = editor.view.dom.querySelector('.zre-slider');
    const seen = transactions(editor);

    editor.commands.command(({ tr }) => {
      tr.setNodeMarkup(0, undefined, { aspect: '16:9' });

      return true;
    });
    expect(editor.view.dom.querySelector('.zre-slider')).toBe(slider);
    expect(slider?.querySelector(':scope > div[data-type="carousel"]')?.getAttribute('data-aspect')).toBe('16:9');

    editor.commands.insertContentAt(at(editor, 'Một', 3) + 1, p('Bốn'));
    expect(slides(editor)).toEqual(['img:a|Một|Bốn|img:b']);
    expect(count(editor)).toBe('1 / 4 (Slide 1 of 4)');
    expect(seen).toHaveLength(2);
  });

  it('tells a screen reader nothing new while text is typed in a slide: its count is a live region', () => {
    const editor = create();
    const observer = new MutationObserver(() => undefined);
    const live = editor.view.dom.querySelector('.zre-slider__count');
    if (!live) {
      throw new Error('no count');
    }
    observer.observe(live, { childList: true, characterData: true, subtree: true });

    editor.commands.insertContentAt(at(editor, 'Một', 3), ' hai');
    editor.commands.insertContentAt(at(editor, 'Một hai', 7), ' ba');
    expect(slides(editor)).toEqual(['img:a|Một hai ba|img:b']);
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
  });

  it("says its words in the editor's language, at once on a change", () => {
    let words = WORDS;
    const editor = create(DOC, options({ words: () => words }));

    words = {
      ...WORDS,
      previous: 'Trang chiếu trước',
      count: 'Trang chiếu {{ current }} trên {{ total }}',
      deletePicture: 'Xóa ảnh',
      options: 'Tuỳ chọn bộ trượt ảnh',
    };
    languageChanged(editor.view);
    expect(count(editor)).toBe('1 / 3 (Trang chiếu 1 trên 3)');
    expect(steps(editor)[0].getAttribute('aria-label')).toBe('Trang chiếu trước');
    expect(button(editor, 'Xóa ảnh')).toBeDefined();
    expect(button(editor, 'Tuỳ chọn bộ trượt ảnh')).toBeDefined();
  });

  it('lets the strip show the slide the selection moves to, found inside the view', () => {
    const editor = create();
    const { strip } = layout(editor);

    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at(editor, 'Một', 3) + 1)),
    );
    expect(editor.state.selection instanceof NodeSelection && editor.state.selection.node.attrs['alt']).toBe('b');
    expect(strip.scrollLeft).toBeGreaterThan(0);
  });

  describe('in a live note', () => {
    /** Two people on one note: two Y.Docs joined as the server joins its clients, each with an editor. */
    function twoPeople(): { a: Editor; b: Editor } {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const relay = {};
      for (const [from, to] of [
        [docA, docB],
        [docB, docA],
      ] as const) {
        from.on('update', (update: Uint8Array, origin: unknown) => {
          if (origin !== relay) {
            Y.applyUpdate(to, update, relay);
          }
        });
      }
      seedYDoc(docA, LIVE);
      const editorOn = (ydoc: Y.Doc) => {
        // As the editor's root deletes the slide in view: selected, then the row's delete.
        let self: Editor | null = null;
        const sliderOptions = options({
          actions: () => ({
            ...options().actions(),
            deleteSlide: (carouselPos, index) => {
              calls.push(`deleteSlide ${carouselPos} ${index}`);
              self
                ?.chain()
                .command(({ tr }) => Boolean(selectSlide(tr, carouselPos, index)))
                .command(({ state, dispatch }) => deleting(slideDeleted, deleteSlide)(state, dispatch))
                .run();
            },
          }),
        });
        const editor = new Editor({
          element: document.body.appendChild(document.createElement('div')),
          // As a live note's editors are built: Yjs owns undo.
          extensions: [
            ...createSchemaExtensions({
              undoRedo: false,
              extend: { carousel: (node) => withSliderView(node, sliderOptions) },
            }),
            CarouselView,
            Collaboration.configure({ document: ydoc, field: 'zdoc' }),
          ],
        });
        self = editor;
        editors.push(editor);

        return editor;
      };

      return { a: editorOn(docA), b: editorOn(docB) };
    }

    it("deletes the slide in view after a collaborator's edit before it, for both", () => {
      const { a, b } = twoPeople();
      a.commands.setTextSelection(at(a, 'Sau', 1));
      const { swipeTo } = layout(a);
      swipeTo(2);

      // B writes in the slide of text before it: every place after moves.
      b.commands.insertContentAt(at(b, 'Một', 3), ' hai ba');
      expect(slides(a)).toEqual(['img:a|Một hai ba|img:b']);

      button(a, 'Delete picture')?.click();
      expect(calls).toEqual([`deleteSlide ${LIVE_CAROUSEL} 2`]);
      expect(slides(a)).toEqual(['img:a|Một hai ba']);
      expect(slides(b)).toEqual(['img:a|Một hai ba']);
      expect(count(a)).toBe('2 / 2 (Slide 2 of 2)');
    });

    it("counts a collaborator's new slide at once, and dispatches nothing of its own for it", () => {
      const { a, b } = twoPeople();
      const seen = transactions(a);

      b.commands.insertContentAt(at(b, 'Một', 3) + 1, p('Bốn'));
      expect(slides(a)).toEqual(['img:a|Một|Bốn|img:b']);
      expect(count(a)).toBe('1 / 4 (Slide 1 of 4)');
      expect(seen).toHaveLength(1);
    });

    it('goes with its slider when a collaborator deletes it: a press on its way lands on nothing', () => {
      const { a, b } = twoPeople();
      const remove = button(a, 'Delete picture');
      expect(remove).toBeDefined();

      b.commands.deleteRange({ from: LIVE_CAROUSEL, to: LIVE_CAROUSEL + b.state.doc.child(1).nodeSize });
      expect(slides(a)).toEqual([]);
      expect(bar(a)).toBeNull();

      remove?.click();
      expect(calls).toEqual([]);
      expect(a.state.doc.textContent).toBe(b.state.doc.textContent);
    });
  });
});
