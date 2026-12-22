import { createSchemaExtensions } from '@codertapsu/editor-core';
import emojiMartData, { type EmojiMartData } from '@emoji-mart/data';
import { memoryStorage } from '@testing/memory-storage';
import { Editor, type JSONContent } from '@tiptap/core';
import type { Mock } from 'vitest';

import type { EmojiKit } from '../models/emoji-kit.model.js';

import { EmojiIndex } from './emoji-index.js';
import { recentEmoji } from './emoji-recents.js';
import { createEmojiSuggestion } from './emoji-suggestion.js';
import { createMentionSuggestion } from './mention-suggestion.js';
import { createSuggestionMenu, markSuggestionListDrawn } from './suggestion-menu.js';

const index = EmojiIndex.fromData(emojiMartData as EmojiMartData);
const FIRE = '\u{1F525}';

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

/** Lets the suggestion's view update, its search and React-free menu writes run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the ":" emoji suggestion', () => {
  let editor: Editor;
  let menu: ReturnType<typeof createSuggestionMenu>;
  let remembered: string[];
  let storage: Storage;
  let load: Mock<() => Promise<EmojiKit>>;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  // `remembered` is emoji-mart's record; `storage` holds ours, which ranks the list.
  const kit = (): EmojiKit => ({ index, remember: (id) => remembered.push(id) });

  beforeEach(() => {
    remembered = [];
    storage = memoryStorage();
    load = vi.fn(() => Promise.resolve(kit()));
  });

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  const create = (content: JSONContent[], options: { editable?: boolean; mentions?: boolean } = {}) => {
    menu = createSuggestionMenu();
    // The keys are a list's only while an editor draws it, as its root marks: this menu's, from the start.
    markSuggestionListDrawn(menu, true);
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions(),
        ...(options.mentions
          ? [createMentionSuggestion({ getResource: () => ({ initialData: [{ id: 'u1', name: 'An' }] }), menu })]
          : []),
        createEmojiSuggestion({ menu, storage, load }),
      ],
      content: { type: 'doc', content },
      editable: options.editable ?? true,
    });
  };
  /** The caret at the end of the document's last textblock. */
  const toEnd = () => editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  /** Text landing at the caret, as a keyboard's or an IME's does: through the document. */
  const type = (value: string) => editor.view.dispatch(editor.state.tr.insertText(value));
  const press = (key: string) =>
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const shown = () => menu.get().items.map((item) => item.id);
  const firstText = () => editor.state.doc.firstChild?.textContent;

  it('downloads nothing when the editor mounts, nor for ":" and one letter', async () => {
    create([p(text('Xin chào'))]);
    toEnd();
    type(' :f');
    await settle();

    expect(load).not.toHaveBeenCalled();
    expect(menu.get().open).toBe(false);
  });

  it('downloads on the first ":xx", saying so meanwhile, then lists the emoji', async () => {
    let arrive: (value: EmojiKit) => void = () => undefined;
    load.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    create([p(text('Nóng'))]);
    toEnd();
    type(' :fi');
    await settle();

    expect(load).toHaveBeenCalledTimes(1);
    expect(menu.get()).toMatchObject({ open: true, kind: 'emoji', loading: true, items: [] });
    // Nothing to pick while it loads: Enter stays the editor's.
    expect(menu.get().select).toBeNull();

    type('re');
    arrive(kit());
    await settle();

    // The list answers the query as it is now.
    expect(menu.get()).toMatchObject({ open: true, kind: 'emoji', loading: false });
    expect(shown()[0]).toBe('fire');
  });

  it('puts the emoji and a space in place of ":query", in the text\'s marks, and records the pick', async () => {
    create([p(text('Nóng ', [{ type: 'bold' }]))]);
    toEnd();
    type(':fire');
    await settle();
    const fire = menu.get().items[0];
    expect(fire?.glyph).toBe(FIRE);

    menu.get().select?.(fire as NonNullable<typeof fire>);
    await settle();

    expect(firstText()).toBe(`Nóng ${FIRE} `);
    expect(editor.state.doc.firstChild?.child(0).marks.map((mark) => mark.type.name)).toEqual(['bold']);
    expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1);
    expect(recentEmoji(storage)).toEqual(['fire']);
    expect(remembered).toEqual(['fire']);
    expect(menu.get().open).toBe(false);
  });

  it('reuses a space already after the query', async () => {
    create([p(text('Trời :fire nóng'))]);
    editor.commands.setTextSelection(1 + 'Trời :fire'.length);
    await settle();
    const fire = menu.get().items.find((item) => item.id === 'fire');

    menu.get().select?.(fire as NonNullable<typeof fire>);

    expect(firstText()).toBe(`Trời ${FIRE} nóng`);
  });

  it('picks with the arrows and Enter, and Escape closes the list until a new ":"', async () => {
    create([p(text('a'))]);
    toEnd();
    type(' :fire');
    await settle();
    const second = shown()[1];

    press('ArrowDown');
    expect(menu.get().index).toBe(1);
    press('Enter');
    await settle();
    expect(firstText()).toBe(`a ${index.search('fire')[1]?.glyph} `);
    expect(remembered).toEqual([second]);

    type(':he');
    await settle();
    expect(menu.get().open).toBe(true);
    press('Escape');
    await settle();
    expect(menu.get().open).toBe(false);
    type('a');
    await settle();
    expect(menu.get().open).toBe(false);
  });

  it('ranks what the user picked before up', async () => {
    storage = memoryStorage({ 'zre.recent-emoji': '["fireworks"]' });
    create([p(text('a'))]);
    toEnd();
    type(' :fi');
    await settle();

    expect(shown()[0]).toBe('fireworks');
  });

  it('starts only after a space or at a line start: a hard break is one, a word or a mention is not', async () => {
    create([p(text(':fi'))]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(true);
    editor.destroy();

    create([p(text('a'), { type: 'hardBreak' }, text(':fi'))]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(true);
    editor.destroy();

    create([p(text('10:30 hay a:fi'))]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    create([p({ type: 'mention', attrs: { id: 'u1', label: 'An', kind: 'user' } }, text(':fi'))]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    // Nor right after bold text: the text node starts there, the line does not.
    editor.destroy();

    create([p(text('Lưu ý', [{ type: 'bold' }]), text(':fi'))]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('never opens in code: ":" there stays code', async () => {
    create([{ type: 'codeBlock', content: [text('a :fire')] }]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    create([p(text('a '), text(':fire', [{ type: 'code' }]))]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('never opens in a read-only editor', async () => {
    create([p(text('a :fire'))], { editable: false });
    toEnd();
    await settle();

    expect(load).not.toHaveBeenCalled();
    expect(menu.get().open).toBe(false);
  });

  it('closes when the download fails, and the next ":xx" tries again', async () => {
    load.mockReturnValueOnce(Promise.reject(new Error('offline')));
    create([p(text('a'))]);
    toEnd();
    type(' :fir');
    await settle();
    expect(menu.get().open).toBe(false);

    type('e');
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(shown()[0]).toBe('fire');
  });

  it('shares the list with "@": the one showing it keeps it, and takes the keys', async () => {
    create([p(text('a'))], { mentions: true });
    toEnd();
    type(' @An');
    await settle();
    expect(menu.get()).toMatchObject({ open: true, kind: 'mention' });

    // "@" takes spaces: it is still active, matching nobody, while ":" lists.
    type(' :fire');
    await settle();
    expect(menu.get()).toMatchObject({ open: true, kind: 'emoji' });

    press('Escape');
    await settle();
    expect(menu.get().open).toBe(false);
  });
});
