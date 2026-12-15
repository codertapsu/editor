import * as Y from 'yjs';

import { createSchemaExtensions, getEditorSchema } from '@codertapsu/editor-core';
import { Editor, type Extensions, getSchema, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import type { Schema } from '@tiptap/pm/model';

import { languageChanged } from './language.js';
import { withTaskItemName } from './task-item-name.js';
import { TaskToggleWithoutFocus } from './task-toggle.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const line = (value: string): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const task = (checked: boolean, value: string, ...nested: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content: [line(value), ...nested],
});
const todos = (...items: JSONContent[]): JSONContent => ({ type: 'taskList', content: items });
const EMPTY = { vi: 'Việc cần làm chưa có nội dung', en: 'Empty to-do' };

/** What a schema is made of, without the functions each build makes anew. */
const shape = (schema: Schema) => ({
  nodes: Object.entries(schema.nodes).map(([name, type]) => ({
    name,
    content: type.spec.content,
    group: type.spec.group,
    inline: type.spec.inline,
    atom: type.spec.atom,
    marks: type.spec.marks,
    attrs: Object.entries(type.spec.attrs ?? {}).map(([attr, spec]) => [attr, spec.default]),
  })),
  marks: Object.keys(schema.marks),
});

describe("a to-do's checkbox", () => {
  let editors: Editor[] = [];
  let empty = EMPTY.vi;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editors.forEach((editor) => editor.destroy());
    editors = [];
    document.body.replaceChildren();
    empty = EMPTY.vi;
  });

  /** The editor's own to-do: named here, ticked without focus (task-toggle). */
  const extensions = (undoRedo = true): Extensions => [
    ...createSchemaExtensions({ undoRedo, extend: { taskItem: (item) => withTaskItemName(item, () => empty) } }),
    TaskToggleWithoutFocus,
  ];
  const mount = (options: Partial<ConstructorParameters<typeof Editor>[0]>): Editor => {
    const editor = new Editor({ element: document.body.appendChild(document.createElement('div')), ...options });
    editors.push(editor);
    return editor;
  };
  const create = (...content: JSONContent[]): Editor =>
    mount({ extensions: extensions(), content: { type: 'doc', content } });
  const boxes = (editor: Editor): HTMLInputElement[] => [
    ...editor.view.dom.querySelectorAll<HTMLInputElement>('li > label > input[type="checkbox"]'),
  ];
  const names = (editor: Editor): (string | null)[] => boxes(editor).map((box) => box.getAttribute('aria-label'));
  /** Each item's stored state, in document order. */
  const ticked = (editor: Editor): boolean[] => {
    const found: boolean[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'taskItem') {
        found.push(node.attrs['checked'] === true);
      }
    });
    return found;
  };
  /** Where the text `value` ends in the document. */
  const after = (editor: Editor, value: string): number => {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isText && node.text?.includes(value)) {
        found = pos + node.text.indexOf(value) + value.length;
      }
    });
    if (found < 0) {
      throw new Error(`no ${value}`);
    }
    return found;
  };

  it("is the item's own line, not its sub-to-dos, which each name their own", () => {
    const editor = create(
      todos(
        task(false, 'Mua sữa'),
        task(true, 'Chuẩn bị họp', todos(task(false, 'Đặt phòng'), task(true, 'Gửi lịch'))),
      ),
    );

    expect(names(editor)).toEqual(['Mua sữa', 'Chuẩn bị họp', 'Đặt phòng', 'Gửi lịch']);
  });

  it('says a mention by its name and a line break as a space, as the read view does', () => {
    const editor = create(
      todos({
        type: 'taskItem',
        attrs: { checked: false },
        content: [
          {
            type: 'paragraph',
            content: [
              text('Gọi '),
              { type: 'mention', attrs: { id: 'u1', label: 'Lan', kind: 'user' } },
              { type: 'hardBreak' },
              text('về hợp đồng'),
            ],
          },
        ],
      }),
    );

    expect(names(editor)).toEqual(['Gọi @Lan về hợp đồng']);
  });

  it("says an empty item is empty, in the editor's language", () => {
    expect(names(create(todos(task(false, ''))))).toEqual([EMPTY.vi]);
    empty = EMPTY.en;
    expect(names(create(todos(task(false, ''))))).toEqual([EMPTY.en]);
  });

  it('says it once: the label holds its box and nothing else', () => {
    const editor = create(todos(task(false, 'Mua sữa'), task(true, '')));

    for (const box of boxes(editor)) {
      const label = box.parentElement;
      expect(label?.tagName).toBe('LABEL');
      expect(label?.childNodes).toHaveLength(1);
      expect(label?.firstChild).toBe(box);
    }
  });

  it('still ticks and unticks from the box: its change event, then the stored state', () => {
    const editor = create(todos(task(false, 'Mua sữa'), task(true, 'Gửi lịch')));
    const press = (nth: number) => {
      const box = boxes(editor)[nth];
      if (!box) {
        throw new Error(`no box ${nth}`);
      }
      box.checked = !box.checked;
      box.dispatchEvent(new Event('change', { bubbles: true }));
    };

    press(0);
    expect(ticked(editor)).toEqual([true, true]);
    press(1);
    expect(ticked(editor)).toEqual([true, false]);
    press(0);
    expect(ticked(editor)).toEqual([false, false]);
    expect(boxes(editor).map((box) => box.checked)).toEqual([false, false]);
    expect(names(editor)).toEqual(['Mua sữa', 'Gửi lịch']);
  });

  it('follows its line as it is edited, and an undo; an edit under it changes no name but its own', () => {
    const editor = create(todos(task(false, 'Mua sữa', todos(task(false, 'Loại không đường')))));

    editor.commands.insertContentAt(after(editor, 'Mua sữa'), ' tươi');
    expect(names(editor)).toEqual(['Mua sữa tươi', 'Loại không đường']);

    editor.commands.undo();
    expect(names(editor)).toEqual(['Mua sữa', 'Loại không đường']);

    editor.commands.insertContentAt(after(editor, 'đường'), ' nữa');
    expect(names(editor)).toEqual(['Mua sữa', 'Loại không đường nữa']);
  });

  it("follows a collaborator's edit", async () => {
    // Two live editors, joined as the server joins its clients (y-keys.spec).
    const relay = {};
    const docA = new Y.Doc();
    const docB = new Y.Doc();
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
    const live = (doc: Y.Doc) =>
      mount({ extensions: [...extensions(false), Collaboration.configure({ document: doc, field: 'zdoc' })] });
    const theirs = live(docA);
    const mine = live(docB);
    await new Promise((resolve) => setTimeout(resolve, 0));

    theirs.commands.setContent({ type: 'doc', content: [todos(task(false, 'Mua sữa'))] });
    expect(names(mine)).toEqual(['Mua sữa']);

    theirs.commands.insertContentAt(after(theirs, 'Mua sữa'), ' tươi');
    expect(names(mine)).toEqual(['Mua sữa tươi']);
  });

  it('says its name in a new language at once, and ProseMirror leaves the item as it drew it', async () => {
    const editor = create(todos(task(false, 'Mua sữa'), task(false, '')));
    const items = [...editor.view.dom.querySelectorAll('li')];

    empty = EMPTY.en;
    languageChanged(editor.view);
    expect(names(editor)).toEqual(['Mua sữa', EMPTY.en]);

    // ProseMirror reads the name's change with the records it took on
    // stopping its DOM observer for that transaction, 20ms later
    // (DOMObserver.stop): unignored, it draws the item anew. Then a change for
    // the view to draw, and the same elements (toEqual would pass a new item
    // drawn alike).
    await new Promise((resolve) => setTimeout(resolve, 50));
    editor.commands.insertContentAt(after(editor, 'Mua sữa'), '!');
    expect([...editor.view.dom.querySelectorAll('li')].map((item) => items.indexOf(item))).toEqual([0, 1]);
    expect(names(editor)).toEqual(['Mua sữa!', EMPTY.en]);

    // Said again from the line as it is now, not as it was first drawn.
    empty = EMPTY.vi;
    languageChanged(editor.view);
    expect(names(editor)).toEqual(['Mua sữa!', EMPTY.vi]);
  });

  it("leaves editor-core's schema as it is: items still nest, and every node and mark is the same", () => {
    const wrapped = createSchemaExtensions({ extend: { taskItem: (item) => withTaskItemName(item, () => empty) } });

    expect(wrapped.find((extension) => extension.name === 'taskItem')?.options).toMatchObject({ nested: true });
    expect(getSchema(wrapped).nodes['taskItem']?.spec.content).toBe('paragraph block*');
    expect(shape(getSchema(wrapped))).toEqual(shape(getEditorSchema()));
  });
});
