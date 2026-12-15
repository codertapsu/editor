import { createSchemaExtensions } from '@codertapsu/editor-core';
import { type CommandProps, Editor, type JSONContent } from '@tiptap/core';
import { GapCursor } from '@tiptap/pm/gapcursor';
import { type Command, NodeSelection } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';

import {
  addTextSlide,
  carouselDelete,
  CarouselKeys,
  carouselState,
  CarouselView,
  deleteCarousel,
  deleteSlide,
  insertImageSlide,
  moveSlide,
  setCarouselAspect,
  slideAt,
} from './carousel.js';
import { LeaveBlock } from './leave-block.js';
import { trackChanges } from './track-changes.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const image = (name: string): JSONContent => ({
  type: 'image',
  attrs: { src: `https://cdn.example.com/${name}.png`, alt: name },
});
const carousel = (...slides: JSONContent[]): JSONContent => ({
  type: 'carousel',
  attrs: { aspect: '16:9' },
  content: slides,
});

describe('carousels', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  /** An editor as the note's: the keys right after the schema. The fixtures end in a line of text. */
  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), CarouselKeys, LeaveBlock],
      content: { type: 'doc', content },
    });
  };
  const run = (command: Command) =>
    editor.commands.command(({ state, dispatch }: CommandProps) => command(state, dispatch));
  const press = (key: string, init: KeyboardEventInit = {}) =>
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  /** The position in the first line of text reading `value`, `offset` into it. */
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
  /** The position of the picture named `name`. */
  const picture = (name: string): number => {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.type.name === 'image' && node.attrs['alt'] === name) {
        found = pos;
      }
      return found < 0;
    });
    return found;
  };
  const select = (name: string) =>
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, picture(name))));
  /** Each carousel as its slides ("img:name" or the text), joined with " | "; a picture as "img:name"; other blocks by type and text. */
  const outline = (): string[] =>
    ((editor.getJSON() as JSONContent).content ?? []).map((block) =>
      block.type === 'carousel'
        ? (block.content ?? [])
            .map((slide) => (slide.type === 'image' ? `img:${slide.attrs?.['alt']}` : (slide.content?.[0]?.text ?? '')))
            .join(' | ')
        : block.type === 'image'
          ? `img:${block.attrs?.['alt']}`
          : `${block.type}: ${block.content?.[0]?.text ?? ''}`,
    );
  /** What is selected: a picture by name, a whole block by type, or the caret's line and offset. */
  const selected = () => {
    const { selection } = editor.state;
    if (selection instanceof NodeSelection) {
      return selection.node.type.name === 'image'
        ? `img:${selection.node.attrs['alt']}`
        : `block:${selection.node.type.name}`;
    }
    return `${selection.$from.parent.type.name}: ${selection.$from.parent.textContent}@${selection.$from.parentOffset}`;
  };
  /** A collaborator's edit to the block at `index`, as y-tiptap applies it: the whole block replaced. */
  const rewrite = (index: number, change: (block: JSONContent) => JSONContent) => {
    const { state, view } = editor;
    let from = 0;
    for (let i = 0; i < index; i += 1) {
      from += state.doc.child(i).nodeSize;
    }
    const block = state.doc.child(index);
    const json = change(JSON.parse(JSON.stringify(block.toJSON())) as JSONContent);
    view.dispatch(state.tr.replaceWith(from, from + block.nodeSize, state.schema.nodeFromJSON(json)));
  };
  /** A picture uploaded for the slide the selection is on, written once the upload is in. */
  const uploadFor = () => {
    const slide = slideAt(editor.state);
    if (!slide) {
      throw new Error('no slide selected');
    }
    const target = { carouselPos: slide.carousel.pos, index: slide.index, anchor: slide.slide.node };
    const changes = trackChanges(editor);
    return (name: string): boolean => {
      const node = editor.schema.nodeFromJSON(image(name));
      let inCarousel = false;
      editor.commands.command(({ tr }) => {
        inCarousel = insertImageSlide(tr, target, changes, node);
        return true;
      });
      changes.stop();
      return inCarousel;
    };
  };

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('finds the slide from a selected picture or a caret in a line of text, and nothing outside', () => {
    create(carousel(image('a'), p('Chữ')), image('ngoài'), p('Sau'));
    select('a');
    expect(slideAt(editor.state)?.index).toBe(0);
    editor.commands.setTextSelection(at('Chữ', 1));
    expect(slideAt(editor.state)?.index).toBe(1);
    select('ngoài');
    expect(slideAt(editor.state)).toBeNull();
    editor.commands.setTextSelection(at('Sau', 1));
    expect(slideAt(editor.state)).toBeNull();
  });

  it('adds a slide of text after this one, the caret in it', () => {
    create(carousel(image('a'), image('b')), p('Sau'));
    select('a');
    run(addTextSlide);

    expect(outline()).toEqual(['img:a |  | img:b', 'paragraph: Sau']);
    expect(selected()).toBe('paragraph: @0');
  });

  it('moves a slide left and right by moving its neighbour, a selected picture staying selected', () => {
    create(carousel(image('a'), image('b'), p('c')), p('Sau'));
    select('b');
    expect(carouselState(editor.state)).toEqual({
      aspect: '16:9',
      picture: true,
      canMoveLeft: true,
      canMoveRight: true,
    });

    run(moveSlide(-1));
    expect(outline()[0]).toBe('img:b | img:a | c');
    expect(selected()).toBe('img:b');
    expect(run(moveSlide(-1))).toBe(false);

    run(moveSlide(1));
    run(moveSlide(1));
    expect(outline()[0]).toBe('img:a | c | img:b');
    expect(carouselState(editor.state)?.canMoveRight).toBe(false);
    editor.commands.undo();
    expect(outline()[0]).toBe('img:a | img:b | c');
  });

  it('deletes a slide, selecting the one in its place, and the carousel with its last slide', () => {
    create(carousel(image('a'), p('b')), p('Sau'));
    select('a');
    run(deleteSlide);
    expect(outline()).toEqual(['b', 'paragraph: Sau']);
    expect(selected()).toBe('paragraph: b@0');

    run(deleteSlide);
    expect(outline()).toEqual(['paragraph: ', 'paragraph: Sau']);
    expect(selected()).toBe('paragraph: @0');
  });

  it('deletes the whole carousel from any slide, a line in its place, the caret in it, in one undo step', () => {
    create(p('Trên'), carousel(image('a'), p('b'), image('c')), p('Sau'));
    select('a');
    expect(carouselState(editor.state)?.picture).toBe(true);
    run(deleteCarousel);
    expect(outline()).toEqual(['paragraph: Trên', 'paragraph: ', 'paragraph: Sau']);
    expect(selected()).toBe('paragraph: @0');
    editor.commands.undo();
    expect(outline()).toEqual(['paragraph: Trên', 'img:a | b | img:c', 'paragraph: Sau']);

    // From a line of text in it, likewise; outside a carousel, nothing.
    editor.commands.setTextSelection(at('b', 1));
    expect(carouselState(editor.state)?.picture).toBe(false);
    run(deleteCarousel);
    expect(outline()).toEqual(['paragraph: Trên', 'paragraph: ', 'paragraph: Sau']);
    expect(run(deleteCarousel)).toBe(false);
  });

  it('sets its shape, the selection kept', () => {
    create(carousel(image('a')), p('Sau'));
    select('a');
    run(setCarouselAspect('auto'));

    expect((editor.getJSON() as JSONContent).content?.[0]?.attrs?.['aspect']).toBe('auto');
    expect(selected()).toBe('img:a');
    expect(carouselState(editor.state)?.aspect).toBe('auto');
  });

  it('never stops an arrow on a gap in a carousel, where two pictures of their own have one', () => {
    /** An ArrowDown from the end of the line above, then from the picture it lands on (jsdom lays nothing out). */
    const arrows = () => {
      editor.view.endOfTextblock = () => true;
      editor.commands.setTextSelection(at('Trước', 5));
      const landed: string[] = [];
      for (let i = 0; i < 2; i += 1) {
        // ProseMirror's own vertical move reads the key's code.
        press('ArrowDown', { keyCode: 40 });
        landed.push(editor.state.selection instanceof GapCursor ? 'gap' : selected());
      }
      return landed;
    };
    create(p('Trước'), carousel(image('a'), image('b')), p('Sau'));
    expect(arrows()).toEqual(['img:a', 'img:b']);
    editor.destroy();

    // A carousel's slides default to pictures, so no gap is valid in one; between blocks, one is.
    create(p('Trước'), image('a'), image('b'), p('Sau'));
    expect(arrows()).toEqual(['img:a', 'gap']);
  });

  it('scrolls its strip to show the slide the selection moves to, whole, and only then', () => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), CarouselKeys, CarouselView, LeaveBlock],
      content: { type: 'doc', content: [carousel(image('a'), p('Một'), image('b')), p('Sau')] },
    });
    // The layout jsdom has none of: a strip 300 wide, its slides 250 wide and 8 apart, moved by its scroll.
    const strip = editor.view.dom.querySelector('div[data-type="carousel"]') as HTMLElement;
    let scrollLeft = 0;
    const scrolls: number[] = [];
    Object.defineProperty(strip, 'scrollLeft', {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value;
        scrolls.push(value);
      },
    });
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 300 });
    strip.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    Array.from(strip.children).forEach((slide, i) => {
      slide.getBoundingClientRect = () => new DOMRect(8 + i * 258 - scrollLeft, 0, 250, 200);
    });

    select('a');
    editor.commands.setTextSelection(at('Sau', 1));
    expect(scrolls).toEqual([]);

    // Onto the line of text, out of view: its start goes to the strip's.
    editor.commands.setTextSelection(at('Một', 0));
    expect(scrolls).toEqual([266]);
    editor.commands.setTextSelection(at('Một', 2));
    expect(scrolls).toEqual([266]);

    select('a');
    expect(scrolls).toEqual([266, 8]);
  });

  describe('a picture uploaded as a slide', () => {
    it('goes in after the slide it was asked for, selected, an edit above moving it', () => {
      create(carousel(image('a'), p('b')), p('Sau'));
      select('a');
      const upload = uploadFor();
      editor.commands.insertContentAt(0, p('Trên'));

      expect(upload('c')).toBe(true);
      expect(outline()).toEqual(['paragraph: Trên', 'img:a | img:c | b', 'paragraph: Sau']);
      expect(selected()).toBe('img:c');
    });

    it("stays in its carousel when a collaborator's edit there rewrites it all", () => {
      create(carousel(image('a'), p('b')), p('Sau'));
      select('a');
      const upload = uploadFor();
      // They type in the slide of text; y-tiptap replaces the whole carousel.
      rewrite(0, (block) => ({
        ...block,
        content: [block.content?.[0] ?? {}, { type: 'paragraph', content: [text('bc')] }],
      }));

      expect(upload('c')).toBe(true);
      expect(outline()[0]).toBe('img:a | img:c | bc');
    });

    it('follows its slide a collaborator moved, in the carousel holding it, of two', () => {
      create(carousel(image('x')), carousel(image('a'), image('b')), p('Sau'));
      select('a');
      const upload = uploadFor();
      rewrite(1, (block) => ({ ...block, content: [...(block.content ?? [])].reverse() }));

      expect(upload('c')).toBe(true);
      expect(outline().slice(0, 2)).toEqual(['img:x', 'img:b | img:a | img:c']);
    });

    it('goes in at its old place when its slide went, and on its own where the carousel was once that went', () => {
      create(carousel(image('a'), image('b')), p('Sau'));
      select('a');
      let upload = uploadFor();
      rewrite(0, (block) => ({ ...block, content: (block.content ?? []).slice(1) }));
      expect(upload('c')).toBe(true);
      expect(outline()[0]).toBe('img:b | img:c');

      select('b');
      upload = uploadFor();
      editor.commands.deleteRange({ from: 0, to: editor.state.doc.child(0).nodeSize });
      expect(upload('d')).toBe(false);
      expect(outline()).toEqual(['img:d', 'paragraph: Sau']);
    });
  });

  describe('Enter, Shift-Enter and Mod-Enter', () => {
    it('Enter in a line of text splits it, its rest the next slide', () => {
      create(carousel(p('Một hai')), p('Sau'));
      editor.commands.setTextSelection(at('Một hai', 4));
      press('Enter');

      const slides = (editor.getJSON() as JSONContent).content?.[0]?.content ?? [];
      expect(slides.map((slide) => `${slide.type}: ${slide.content?.[0]?.text}`)).toEqual([
        'paragraph: Một ',
        'paragraph: hai',
      ]);
    });

    it('Shift-Enter breaks the line, the slide staying one', () => {
      create(carousel(p('Một hai')), p('Sau'));
      editor.commands.setTextSelection(at('Một hai', 4));
      press('Enter', { shiftKey: true });

      const slides = (editor.getJSON() as JSONContent).content?.[0]?.content ?? [];
      expect(slides).toHaveLength(1);
      expect(slides[0]?.content?.map((inline) => inline.type)).toEqual(['text', 'hardBreak', 'text']);
    });

    it('Enter on an empty last slide of text leaves the carousel, the slide gone', () => {
      create(carousel(image('a'), p()), p('Sau'));
      editor.commands.setTextSelection(at('', 0));
      press('Enter');

      expect(outline()).toEqual(['img:a', 'paragraph: ', 'paragraph: Sau']);
      expect(selected()).toBe('paragraph: @0');
    });

    it('Enter on the only slide, empty, leaves a line where the carousel was', () => {
      create(p('Trước'), carousel(p()), p('Sau'));
      editor.commands.setTextSelection(at('', 0));
      press('Enter');

      expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);
    });

    it('Mod-Enter leaves the carousel from any slide', () => {
      create(carousel(p('Một'), image('a')), p('Sau'));
      editor.commands.setTextSelection(at('Một', 1));
      press('Enter', { ctrlKey: true });

      expect(outline()).toEqual(['Một | img:a', 'paragraph: ', 'paragraph: Sau']);
      expect(selected()).toBe('paragraph: @0');
    });
  });

  describe('Backspace and Delete', () => {
    it.each(['Backspace', 'Delete'])(
      '%s on its only picture, selected, takes the carousel, a line in its place',
      (key) => {
        create(p('Trước'), carousel(image('a')), p('Sau'));
        select('a');
        press(key);

        expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);
        expect(selected()).toBe('paragraph: @0');
        editor.commands.undo();
        expect(outline()[1]).toBe('img:a');
      },
    );

    it.each(['Backspace', 'Delete'])('%s on its only slide, an empty line, takes the carousel', (key) => {
      create(p('Trước'), carousel(p()), p('Sau'));
      editor.commands.setTextSelection(at('', 0));
      press(key);

      expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);
    });

    it('Backspace on an empty first slide deletes it, the next selected; any other picture goes as usual', () => {
      create(carousel(p(), image('a'), image('b')), p('Sau'));
      editor.commands.setTextSelection(at('', 0));
      press('Backspace');
      expect(outline()[0]).toBe('img:a | img:b');
      expect(selected()).toBe('img:a');

      press('Backspace');
      expect(outline()[0]).toBe('img:b');
    });

    it('Backspace at the start of the line after goes into its last slide, never selecting it whole', () => {
      create(carousel(p('Một'), image('a')), p('Sau'));
      editor.commands.setTextSelection(at('Sau', 0));
      press('Backspace');
      expect(selected()).toBe('img:a');
      expect(outline()).toEqual(['Một | img:a', 'paragraph: Sau']);

      editor.commands.setContent({ type: 'doc', content: [carousel(image('a'), p('Một')), p(), p('Sau')] });
      editor.commands.setTextSelection(at('', 0));
      press('Backspace');
      // The empty line goes, as ProseMirror's own Backspace would take it.
      expect(outline()).toEqual(['img:a | Một', 'paragraph: Sau']);
      expect(selected()).toBe('paragraph: Một@3');
    });

    it('Delete at the end of the line before goes into its first slide', () => {
      create(p('Trước'), carousel(image('a'), p('Một')), p('Sau'));
      editor.commands.setTextSelection(at('Trước', 5));
      press('Delete');
      expect(selected()).toBe('img:a');

      editor.commands.setContent({ type: 'doc', content: [p(), carousel(p('Một'), image('a')), p('Sau')] });
      editor.commands.setTextSelection(at('', 0));
      press('Delete');
      expect(outline()).toEqual(['Một | img:a', 'paragraph: Sau']);
      expect(selected()).toBe('paragraph: Một@0');
    });

    it('takes the carousel a cut emptied, as ProseMirror fills it with an empty picture, the caret in its place', () => {
      create(p('Trước'), carousel(image('a')), p('Sau'));
      select('a');
      editor.view.dispatch(editor.state.tr.deleteSelection().setMeta('uiEvent', 'cut'));

      expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);
      expect(selected()).toBe('paragraph: @0');
      // One undo step brings the carousel back whole.
      editor.commands.undo();
      expect(outline()[1]).toBe('img:a');
    });

    it('takes the carousel a drag emptied, the picture selected where it was dropped', () => {
      create(p('Trước'), carousel(image('a')), p('Sau'));
      const moved = editor.state.doc.nodeAt(picture('a'));
      select('a');
      // As ProseMirror moves a dragged block: out of its place, in at the drop, selected there.
      const tr = editor.state.tr.deleteSelection();
      // Dropped before the last line, "Sau".
      const drop = tr.doc.content.size - (tr.doc.lastChild?.nodeSize ?? 0);
      if (moved) {
        tr.insert(drop, moved).setSelection(NodeSelection.create(tr.doc, drop)).setMeta('uiEvent', 'drop');
      }
      editor.view.dispatch(tr);

      expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'img:a', 'paragraph: Sau']);
      expect(selected()).toBe('img:a');
    });

    it("leaves a carousel a collaborator's change emptied to their editor", () => {
      create(p('Trước'), carousel(image('a')), p('Sau'));
      select('a');
      editor.view.dispatch(editor.state.tr.deleteSelection().setMeta(ySyncPluginKey, { isChangeOrigin: true }));

      expect(outline()).toEqual(['paragraph: Trước', 'img:null', 'paragraph: Sau']);
    });

    it('leaves code after a carousel to its own keys, and the middle of a line to the editor', () => {
      create(
        carousel(image('a')),
        { type: 'codeBlock', attrs: { language: 'plaintext' }, content: [text('x')] },
        p('Sau'),
      );
      editor.commands.setTextSelection(at('x', 0));
      expect(run(carouselDelete(-1))).toBe(false);
      editor.commands.setTextSelection(at('Sau', 1));
      expect(run(carouselDelete(-1))).toBe(false);
    });
  });
});
