import { createSchemaExtensions, EDITOR_PROFILES } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import type { ReferenceOffer } from '../mobile/insert-sheet.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { matchSlashItems, slashItems } from './slash-items.js';

const VI: Record<string, string> = {
  'rich-editor.heading-1': 'Tiêu đề 1',
  'rich-editor.heading-2': 'Tiêu đề 2',
  'rich-editor.heading-3': 'Tiêu đề 3',
  'rich-editor.todo-list': 'Danh sách việc',
};
const english: EditorTranslate = (_key, fallback) => fallback;
const vietnamese: EditorTranslate = (key, fallback) => VI[key] ?? fallback;

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('the "/" items', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content },
    });
    // The caret in the first textblock, as where "/" was typed.
    editor.commands.setTextSelection(2);
  };
  const ids = (profile: 'note' | 'comment', options: { canMention?: boolean; allowed?: number } = {}) =>
    slashItems(
      editor,
      {
        capabilities: EDITOR_PROFILES[profile],
        canMention: options.canMention ?? false,
        allowed: options.allowed ?? 1,
      },
      english,
    ).map((item) => item.id);

  it('offers, in a note, the blocks a paragraph turns into, then what "+" inserts, then an emoji', () => {
    create(p('a'));

    expect(ids('note')).toEqual([
      'heading-1',
      'heading-2',
      'heading-3',
      'bullet-list',
      'numbered-list',
      'todo-list',
      'quote',
      'code-block',
      'callout',
      'image',
      'video',
      'file',
      'embed',
      'table',
      'details',
      'divider',
      'emoji',
    ]);
    expect(ids('note', { canMention: true })).toContain('mention');
  });

  it('offers only what the profile has: a comment has no tables, callouts, sections or embeds', () => {
    create(p('a'));

    expect(ids('comment')).toEqual([
      'heading-1',
      'heading-2',
      'heading-3',
      'bullet-list',
      'numbered-list',
      'todo-list',
      'quote',
      'code-block',
      'image',
      'video',
      'file',
      'emoji',
    ]);
  });

  it('never offers the block the caret is already in, nor a table in a table', () => {
    create({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'a' }] });
    expect(ids('note')).toEqual(expect.arrayContaining(['paragraph', 'heading-1', 'heading-3']));
    expect(ids('note')).not.toContain('heading-2');
    editor.destroy();

    create({ type: 'bulletList', content: [{ type: 'listItem', content: [p('a')] }] });
    expect(ids('note')).not.toContain('bullet-list');
    // A list item holds a paragraph first: no heading there.
    expect(ids('note')).not.toContain('heading-1');
    editor.destroy();

    create({
      type: 'table',
      content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('a')] }] }],
    });
    expect(ids('note')).not.toContain('table');
  });

  it('offers nothing past the schema ceiling: every item says the schema it needs', () => {
    create(p('a'));

    expect(
      slashItems(editor, { capabilities: EDITOR_PROFILES.note, canMention: true, allowed: 1 }, english).every(
        (item) => item.schema === 1,
      ),
    ).toBe(true);
    expect(ids('note', { allowed: 0 })).toEqual([]);
  });

  it("offers stack B's blocks in a note from schema 2 only, after the other blocks, and never in a comment", () => {
    create(p('a'));

    expect(ids('note', { allowed: 1 })).not.toContain('steps');
    expect(ids('note', { allowed: 1 })).not.toContain('contents');
    expect(ids('note', { allowed: 1 })).not.toContain('tabs');
    expect(ids('note', { allowed: 1 })).not.toContain('code-group');
    expect(ids('note', { allowed: 1 })).not.toContain('carousel');
    expect(ids('note', { allowed: 2 })).toEqual(
      expect.arrayContaining(['divider', 'steps', 'tabs', 'code-group', 'carousel', 'contents', 'emoji']),
    );
    expect(ids('note', { allowed: 2 }).indexOf('steps')).toBe(ids('note', { allowed: 2 }).indexOf('divider') + 1);
    expect(
      slashItems(editor, { capabilities: EDITOR_PROFILES.note, canMention: false, allowed: 2 }, english).find(
        (item) => item.id === 'steps',
      )?.schema,
    ).toBe(2);
    expect(ids('comment', { allowed: 2 })).not.toContain('steps');
    expect(ids('comment', { allowed: 2 })).not.toContain('contents');
    expect(ids('comment', { allowed: 2 })).not.toContain('tabs');
    expect(ids('comment', { allowed: 2 })).not.toContain('carousel');
  });

  it('offers chips after what "+" inserts: a task or a note where the host lends its provider, and a day', () => {
    create(p('a'));
    const offered = (references: ReferenceOffer, allowed = 1) =>
      slashItems(editor, { capabilities: EDITOR_PROFILES.note, canMention: true, allowed, references }, english);
    const ids = (references: ReferenceOffer, allowed = 1) => offered(references, allowed).map((item) => item.id);

    expect(ids({ kinds: ['task'], dates: true }).slice(-4)).toEqual(['task', 'date', 'mention', 'emoji']);
    // Stack B's blocks come before them.
    expect(ids({ kinds: ['task', 'note'], dates: true }, 2).slice(-6)).toEqual([
      'contents',
      'task',
      'note',
      'date',
      'mention',
      'emoji',
    ]);
    expect(ids({ kinds: [], dates: false })).not.toContain('date');
    expect(
      offered({ kinds: ['task', 'note'], dates: true })
        .slice(-5, -2)
        .map(({ label, icon }) => [label, icon]),
    ).toEqual([
      ['Link a task', 'task_alt'],
      ['Link a note', 'description'],
      ['Date', 'event'],
    ]);

    const found = (query: string) =>
      matchSlashItems(offered({ kinds: ['task', 'note'], dates: true }), query).map((item) => item.id);
    expect(found('issue')).toEqual(['task']);
    expect(found('wiki')).toEqual(['note']);
    expect(found('deadline')).toEqual(['date']);
    expect(found('cong viec')).toEqual(['task']);
    expect(found('ghi chú')).toEqual(['note']);
  });

  it('offers no chip in a section’s title, which holds text only', () => {
    create({
      type: 'details',
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'Ý chính' }] },
        { type: 'detailsContent', content: [p('Chi tiết')] },
      ],
    });
    const ids = () =>
      slashItems(
        editor,
        {
          capabilities: EDITOR_PROFILES.note,
          canMention: true,
          allowed: 1,
          references: { kinds: ['task'], dates: true },
        },
        english,
      ).map((item) => item.id);
    expect(editor.state.selection.$from.parent.type.name).toBe('detailsSummary');

    expect(ids()).not.toContain('task');
    expect(ids()).not.toContain('date');

    // In its body, where one can go.
    editor.commands.setTextSelection(14);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(ids()).toContain('task');
    expect(ids()).toContain('date');
  });

  it('finds an item by a word of its label, a keyword or part of its label, diacritics and case ignored', () => {
    create(p('a'));
    const items = slashItems(editor, { capabilities: EDITOR_PROFILES.note, canMention: false, allowed: 1 }, vietnamese);
    const found = (query: string) => matchSlashItems(items, query).map((item) => item.id);

    expect(found('')).toHaveLength(items.length);
    expect(found('h2')[0]).toBe('heading-2');
    expect(found('todo')).toEqual(['todo-list']);
    expect(
      matchSlashItems(
        slashItems(editor, { capabilities: EDITOR_PROFILES.note, canMention: false, allowed: 2 }, vietnamese),
        'buoc',
      ).map((item) => item.id),
    ).toContain('steps');
    // The image slider by its name, and by the word it had before.
    expect(
      matchSlashItems(
        slashItems(editor, { capabilities: EDITOR_PROFILES.note, canMention: false, allowed: 2 }, vietnamese),
        'bộ trượt ảnh',
      ).map((item) => item.id),
    ).toEqual(['carousel']);
    expect(
      matchSlashItems(
        slashItems(editor, { capabilities: EDITOR_PROFILES.note, canMention: false, allowed: 2 }, vietnamese),
        'băng chuyền',
      ).map((item) => item.id),
    ).toEqual(['carousel']);
    expect(found('TIEU').slice(0, 3)).toEqual(['heading-1', 'heading-2', 'heading-3']);
    expect(found('tiêu')).toEqual(found('tieu'));
    expect(found('việc')).toEqual(['todo-list']);
    expect(found('ima')[0]).toBe('image');
    expect(found('home')).toEqual([]);
  });
});
