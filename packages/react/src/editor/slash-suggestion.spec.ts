import { createSchemaExtensions, EDITOR_PROFILES } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Mock } from 'vitest';

import { slashItems } from './slash-items.js';
import { createSlashSuggestion, type SlashLater } from './slash-suggestion.js';
import { createSuggestionMenu, markSuggestionListDrawn, suggestionKeyDown } from './suggestion-menu.js';

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

/** Lets the suggestion's view update and its list write run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the "/" menu', () => {
  let editor: Editor;
  let menu: ReturnType<typeof createSuggestionMenu>;
  let enabled: boolean;
  let later: Mock<(later: SlashLater, range: { from: number; to: number }) => void>;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    enabled = true;
    later = vi.fn();
  });

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  const create = (content: JSONContent[], editable = true) => {
    menu = createSuggestionMenu();
    // The keys are a list's only while an editor draws it, as its root marks: this menu's, from the start.
    markSuggestionListDrawn(menu, true);
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions(),
        createSlashSuggestion({
          menu,
          enabled: () => enabled,
          items: (current) =>
            slashItems(
              current,
              { capabilities: EDITOR_PROFILES.note, canMention: false, allowed: 1 },
              (_key, fallback) => fallback,
            ),
          later,
        }),
      ],
      content: { type: 'doc', content },
      editable,
    });
  };
  const toEnd = () => editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  const type = (value: string) => editor.view.dispatch(editor.state.tr.insertText(value));
  const press = (key: string) =>
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  /** Each block as its type and text. */
  const blocks = () =>
    ((editor.getJSON() as JSONContent).content ?? []).map(
      (block) =>
        `${block.type}${block.attrs?.['level'] ? block.attrs['level'] : ''}:${(block.content ?? []).map((n) => n.text ?? '').join('')}`,
    );
  /** As a pause in typing does: the next change starts a new undo step. */
  const pause = () => editor.view.dispatch(closeHistory(editor.state.tr));

  it('lists every item for "/" at a line start, placed at the query', async () => {
    create([{ type: 'paragraph' }]);
    toEnd();
    type('/');
    await settle();

    expect(menu.get()).toMatchObject({ open: true, kind: 'slash' });
    expect(menu.get().items.map((item) => item.id)[0]).toBe('heading-1');
    expect(menu.get().items.every((item) => Boolean(item.icon))).toBe(true);
    expect(menu.get().rect).toEqual(expect.any(Function));
  });

  it('turns the block into a heading, "/h1" gone with it, and one undo brings both back', async () => {
    create([{ type: 'paragraph' }]);
    toEnd();
    type('/h1');
    await settle();
    pause();

    press('Enter');
    await settle();
    // The schema keeps a paragraph after a last heading (TrailingNode).
    expect(blocks()).toEqual(['heading1:', 'paragraph:']);
    expect(menu.get().open).toBe(false);

    editor.commands.undo();
    expect(blocks()).toEqual(['paragraph:/h1']);
  });

  it('inserts a divider in place of "/div", and one undo takes both back', async () => {
    create([p(text('Trên'))]);
    toEnd();
    editor.commands.splitBlock();
    type('/div');
    await settle();
    pause();

    press('Enter');
    await settle();
    expect(blocks()).toContain('horizontalRule:');
    expect(blocks().join()).not.toContain('/div');

    editor.commands.undo();
    expect(blocks()).toEqual(['paragraph:Trên', 'paragraph:/div']);
  });

  it('leaves "/home" as typed when nothing matches: Enter is the editor’s', async () => {
    create([{ type: 'paragraph' }]);
    toEnd();
    type('/home');
    await settle();
    expect(menu.get().open).toBe(false);

    press('Enter');
    await settle();
    expect(blocks()).toEqual(['paragraph:/home', 'paragraph:']);
  });

  it('stays closed for "1/2", "and/or", and after a space', async () => {
    create([{ type: 'paragraph' }]);
    toEnd();
    type('1/2 and/or');
    await settle();
    expect(menu.get().open).toBe(false);

    type(' /');
    await settle();
    expect(menu.get().open).toBe(true);
    type(' ');
    await settle();
    expect(menu.get().open).toBe(false);
    expect(blocks()).toEqual(['paragraph:1/2 and/or / ']);
  });

  it('closes on Escape until the next "/", whatever is typed on', async () => {
    create([{ type: 'paragraph' }]);
    toEnd();
    type('/he');
    await settle();
    expect(menu.get().open).toBe(true);

    press('Escape');
    await settle();
    expect(menu.get().open).toBe(false);
    type('ad');
    await settle();
    expect(menu.get().open).toBe(false);

    type(' /');
    await settle();
    expect(menu.get().open).toBe(true);
  });

  it('never opens in code, in a read-only editor, or where "/" is off (a phone, a comment)', async () => {
    create([{ type: 'codeBlock', content: [text('a /')] }]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    create([p(text('a '), text('/he', [{ type: 'code' }]))]);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    create([p(text('a /he'))], false);
    toEnd();
    await settle();
    expect(menu.get().open).toBe(false);
    editor.destroy();

    enabled = false;
    create([{ type: 'paragraph' }]);
    toEnd();
    type('/');
    await settle();
    expect(menu.get().open).toBe(false);
  });

  it('hands what finishes later over, "/image" left in place until it lands', async () => {
    create([{ type: 'paragraph' }]);
    toEnd();
    type('/image');
    await settle();

    press('Enter');
    await settle();
    expect(later).toHaveBeenCalledWith({ kind: 'pick', media: 'image' }, { from: 1, to: 7 });
    expect(blocks()).toEqual(['paragraph:/image']);
    expect(menu.get().open).toBe(false);
  });

  it('leaves Enter to an IME that is composing', async () => {
    create([{ type: 'paragraph' }]);
    toEnd();
    type('/h1');
    await settle();

    expect(menu.get().open).toBe(true);
    expect(suggestionKeyDown(menu, new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }), 'slash')).toBe(
      false,
    );
  });
});
