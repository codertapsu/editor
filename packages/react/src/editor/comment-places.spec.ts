import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Awareness } from 'y-protocols/awareness';

import { collaborationExtensions } from './collaboration.js';
import { commentAt, CommentLayer } from './comment-layer.js';
import { CommentPlaces, editorText, passageOf } from './comment-places.js';
import { withDetailsToggle } from './details-view.js';
import { TabsView } from './tabs.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

describe('the commented passages of an editor', () => {
  let editors: Editor[] = [];
  let comments: CommentPlaces;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    comments.destroy();
    editors.forEach((editor) => editor.destroy());
    editors = [];
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const open = (...content: JSONContent[]): Editor => {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({
          extend: { details: (details) => withDetailsToggle(details, () => ({ show: 'Show', hide: 'Hide' })) },
        }),
        TabsView.configure({ names: () => ({ tab: 'Tab {{ number }}' }) }),
        CommentLayer,
      ],
      content: { type: 'doc', content },
    });
    editors.push(editor);
    comments = new CommentPlaces(editor);

    return editor;
  };
  /** Two people's editors of one shared document. */
  const share = (content: JSONContent[], version: () => string | null = () => 'e1', client?: number) => {
    const seed = new Y.Doc();
    seed.clientID = client ?? seed.clientID;
    seedYDoc(seed, { type: 'doc', content });
    const docs = [new Y.Doc(), new Y.Doc()];
    docs.forEach((doc) => Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed)));
    const relay = {};
    docs.forEach((doc, at) =>
      doc.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== relay) {
          Y.applyUpdate(docs[1 - at] as Y.Doc, update, relay);
        }
      }),
    );
    const [mine, theirs] = docs.map((doc) => {
      const editor = new Editor({
        element: document.body.appendChild(document.createElement('div')),
        extensions: [
          ...createSchemaExtensions({ undoRedo: false }),
          CommentLayer,
          ...collaborationExtensions({
            doc,
            field: 'zdoc',
            provider: { awareness: new Awareness(doc) },
            user: { id: 'u', name: 'U', color: '#000' },
            version,
          }),
        ],
      });
      editors.push(editor);

      return editor;
    }) as [Editor, Editor];
    comments = new CommentPlaces(mine);

    return { mine, theirs };
  };
  /** Where some words are in an editor. */
  const at = (editor: Editor, words: string) => {
    const index = editorText(editor.state.doc);
    const start = index.text.indexOf(words);

    return index.range(start, start + words.length)!;
  };
  const keep = (editor: Editor, words: string, id = 'a') => ({ id, ...passageOf(editor, at(editor, words))! });
  const marked = (editor: Editor) =>
    [...editor.view.dom.querySelectorAll('.zre-comment')].map((mark) => mark.textContent);
  const placed = (editor: Editor, id = 'a') => {
    const place = comments.places.get().get(id);

    return place && editor.state.doc.textBetween(place.from, place.to, '|');
  };

  it('are marked where their words are, and told by a place in them', () => {
    const editor = open(p(text('Họp thứ hai lúc 9 giờ')), p(text('Mang hợp đồng')));
    const [time, wide] = [keep(editor, '9 giờ', 'time'), keep(editor, 'lúc 9 giờ Mang', 'wide')];
    comments.show([time, wide]);

    expect([placed(editor, 'time'), placed(editor, 'wide')]).toEqual(['9 giờ', 'lúc 9 giờ|Mang']);
    const { from, to } = at(editor, '9 giờ');
    // The shorter of two, and none right after it.
    expect(commentAt(editor.state, from + 1)).toBe('time');
    expect(commentAt(editor.state, at(editor, 'Mang').from + 1)).toBe('wide');
    expect(commentAt(editor.state, at(editor, 'Mang').to)).toBeNull();
    expect(commentAt(editor.state, 1)).toBeNull();
    expect(to - from).toBe(5);
    expect(marked(editor).join('')).toContain('9 giờ');
  });

  it('move with the text, and what is written right beside one is not of it', () => {
    const editor = open(p(text('Mang hợp đồng cho khách')));
    comments.show([keep(editor, 'hợp đồng')]);
    editor.commands.insertContentAt(1, 'Nhớ ');
    const { from, to } = at(editor, 'hợp đồng');
    editor.commands.insertContentAt(to, ' mới');
    editor.commands.insertContentAt(from, 'bản ');
    editor.commands.insertContentAt(at(editor, 'đồng').from, 'lao ');

    expect(placed(editor)).toBe('hợp lao đồng');
    expect(marked(editor)).toEqual(['hợp lao đồng']);
  });

  it('are gone with their words, and there again once those are', () => {
    const editor = open(p(text('Mang hợp đồng cho khách')), p(text('Hai')));
    comments.show([keep(editor, 'hợp đồng')]);
    editor.commands.deleteRange(at(editor, 'hợp đồng '));
    expect(comments.places.get().size).toBe(0);
    expect(marked(editor)).toEqual([]);

    editor.commands.insertContentAt(at(editor, 'cho').from, 'hợp đồng ');
    expect(placed(editor)).toBeUndefined();
    vi.advanceTimersByTime(1_000);
    expect(placed(editor)).toBe('hợp đồng');
  });

  it('take a chip whole, by the words it stands for', () => {
    const mai = { type: 'mention', attrs: { id: 'mai', label: 'Mai' } };
    const editor = open(p(text('Gọi '), mai, text(' trước')));
    const kept = keep(editor, 'Gọi @Mai');
    expect(kept.quote).toBe('Gọi @Mai');
    comments.show([kept]);

    const place = comments.places.get().get('a')!;
    expect(editor.state.doc.slice(place.from, place.to).size).toBe(5);
  });

  it('are none of spaces alone, nor of a picture', () => {
    const editor = open(p(text('a   b')), { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } });

    expect(passageOf(editor, { from: 2, to: 5 })).toBeNull();
    expect(passageOf(editor, { from: 7, to: 8 })).toBeNull();
  });

  it('mark the one being read, and one being commented on, more strongly', () => {
    const editor = open(p(text('Một hai ba')));
    comments.show([keep(editor, 'Một'), keep(editor, 'ba', 'b')]);
    comments.point('b');
    const strong = () => [...editor.view.dom.querySelectorAll('.zre-comment--current')].map((mark) => mark.textContent);
    expect(strong()).toEqual(['ba']);
    comments.point(null);
    comments.hold(keep(editor, 'hai'));
    expect(strong()).toEqual(['hai']);
    expect(commentAt(editor.state, at(editor, 'hai').from)).toBeNull();
    comments.hold(null);
    expect(marked(editor)).toEqual(['Một', 'ba']);
  });

  it('are told in the text’s order, once for each time that changes', () => {
    const editor = open(p(text('Một hai ba')), p(text('Bốn')));
    const told: (readonly string[])[] = [];
    comments.found.subscribe(() => told.push(comments.found.get()));
    comments.show([keep(editor, 'Bốn', 'last'), keep(editor, 'hai', 'middle'), keep(editor, 'Một', 'first')]);
    editor.commands.insertContentAt(1, 'Nhớ ');
    expect(told).toEqual([['first', 'middle', 'last']]);
    editor.commands.deleteRange(at(editor, 'hai'));
    expect(told.at(-1)).toEqual(['first', 'last']);
  });

  it('are what is selected, or nothing where that has no words', () => {
    const editor = open(p(text('Một hai ba')));
    editor.commands.setTextSelection(at(editor, 'hai'));
    expect(comments.selected()).toMatchObject({ quote: 'hai' });
    editor.commands.setTextSelection(3);
    expect(comments.selected()).toBeNull();
  });

  it('are brought out of a closed section and another tab, the caret left where it is', () => {
    const scrolled: (string | null)[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.textContent);
    };
    const tab = (title: string, words: string): JSONContent => ({
      type: 'tab',
      content: [{ type: 'tabTitle', content: [text(title)] }, p(text(words))],
    });
    const editor = open(
      p(text('Đầu')),
      {
        type: 'details',
        attrs: { open: false },
        content: [
          { type: 'detailsSummary', content: [text('Mục')] },
          { type: 'detailsContent', content: [p(text('trong mục đóng'))] },
        ],
      },
      { type: 'tabs', content: [tab('Một', 'đang mở'), tab('Hai', 'thẻ kia')] },
    );
    comments.show([keep(editor, 'mục đóng'), keep(editor, 'thẻ kia', 'b')]);
    editor.commands.setTextSelection(2);
    comments.reveal('a');
    expect(editor.state.doc.child(1).attrs['open']).toBe(true);
    const shown = () => editor.view.dom.querySelector('.zre-tab--active')?.textContent;
    expect(shown()).toContain('Một');
    comments.reveal('b');
    expect(shown()).toContain('Hai');

    expect(editor.state.selection.from).toBe(2);
    expect(scrolled).toEqual(['trong mục đóng', 'thẻ kia']);
    comments.reveal('nobody');
    expect(scrolled).toHaveLength(2);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('are drawn anew over a word being composed only once it has ended', () => {
    const editor = open(p(text('Một hai ba')));
    const kept = [keep(editor, 'Một')];
    const composing = vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
    comments.show(kept);
    expect(marked(editor)).toEqual([]);

    composing.mockReturnValue(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'));
    vi.advanceTimersByTime(1);
    expect(marked(editor)).toEqual(['Một']);
  });

  describe('in a shared document', () => {
    it('are followed through what others change, though their own words change with it', () => {
      const { mine, theirs } = share([p(text('Mang hợp đồng cho khách')), p(text('Hai'))]);
      const kept = keep(mine, 'hợp đồng');
      expect(kept.anchor).toContain('"y":"e1 ');
      comments.show([kept]);
      theirs.commands.insertContentAt(0, p(text('hợp đồng khác')));
      theirs.commands.insertContentAt(at(theirs, 'đồng cho').from, 'tác và ');
      expect(placed(mine)).toBe('hợp tác và đồng');
      theirs.commands.insertContentAt(at(theirs, ' cho khách').from, ' mới');
      expect(placed(mine)).toBe('hợp tác và đồng');

      // Its last word deleted: up to where it was, and nothing of what comes next.
      theirs.commands.deleteRange(at(theirs, ' đồng mới'));
      // Which of the two spaces around it went is the binding's choice.
      expect(placed(mine)?.trim()).toBe('hợp tác và');
    });

    it('are found by somebody else at the same place, whatever was written before them', () => {
      const { mine, theirs } = share([p(text('một hai một hai'))]);
      const second = { from: 9, to: 12 };
      const kept = { id: 'a', ...passageOf(mine, second)! };
      mine.commands.insertContentAt(1, 'hai một ');
      comments.destroy();
      comments = new CommentPlaces(theirs);
      comments.show([kept]);

      expect(comments.places.get().get('a')).toEqual({ from: 17, to: 20 });
    });

    it('are looked for by their words in one made anew, whose places are others', () => {
      // Seeded by the same server: each letter goes by the number another had.
      const { mine } = share([p(text('Mang hợp đồng cho khách'))], () => 'e1', 7);
      const kept = keep(mine, 'hợp đồng');
      comments.destroy();
      const anew = share([p(text('Nhớ mang thêm bản hợp đồng cho khách'))], () => 'e2', 7);
      comments.show([kept]);

      expect(placed(anew.mine)).toBe('hợp đồng');
    });
  });
});
