import { createEnvelope, createSchemaExtensions, requiredSchema, SCHEMA_VERSION } from '@codertapsu/editor-core';
import * as markdown from '@codertapsu/editor-core/markdown';
import { SCHEMA_2_SAMPLES } from '@testing/schema-2-samples';
import { Editor, Extension, type JSONContent } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import type { Editor as ReactEditor } from '@tiptap/react';

import type { EditorTemplate } from '../models/editor-template.model.js';

import { insertTemplate, listedTemplates, loadMarkdown, templateDoc } from './templates.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => (value ? { type: 'paragraph', content: [text(value)] } : { type: 'paragraph' });
const heading = (value: string): JSONContent => ({ type: 'heading', attrs: { level: 2 }, content: [text(value)] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const template = (content: EditorTemplate['content']): EditorTemplate => ({ id: 't', name: 'T', content });

describe('the templates the sheet lists', () => {
  const object = doc(p('Words'));

  it('are none when the host answers with no list', () => {
    expect(listedTemplates({ templates: [] }, true)).toBeNull();
    expect(listedTemplates(null, true)).toBeNull();
  });

  it("keep the host's order, leaving out each without an id, a name, or content to read", () => {
    const answer = [
      { id: 'a', name: 'A', content: object },
      { id: 1, name: 'Numbered', content: object },
      { id: 'b', content: object },
      { id: 'c', name: 'C' },
      null,
      { id: 'd', name: 'D', content: '# Markdown' },
      { id: 'e', name: 'E', content: 42 },
      { id: 'f', name: 'F', content: object },
    ];

    expect(listedTemplates(answer, true)?.map((each) => each.id)).toEqual(['a', 'd', 'f']);
    // Without the host's Markdown, one written in it is left out.
    expect(listedTemplates(answer, false)?.map((each) => each.id)).toEqual(['a', 'f']);
  });

  it('leave out one whose name is blank, and take a description that is no string as none', () => {
    const answer = [
      { id: 'a', name: '  ', content: object },
      { id: 'b', name: 'B', description: { en: 'For the team', vi: 'Cho cả nhóm' }, content: object },
      { id: 'c', name: 'C', description: 'For the team', content: object },
    ];

    expect(listedTemplates(answer, true)).toStrictEqual([
      { id: 'b', name: 'B', content: object },
      { id: 'c', name: 'C', description: 'For the team', content: object },
    ]);
  });
});

describe('what a template puts in', () => {
  let editor: ReactEditor;

  beforeAll(() => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({}),
    }) as unknown as ReactEditor;
  });

  afterAll(() => {
    editor.destroy();
  });

  it('is a stored value read as any is: a document, or an envelope', () => {
    expect(templateDoc(editor, template(doc(heading('Plan'), p('Monday'))), 2, null)).toMatchObject(
      doc(heading('Plan'), p('Monday')),
    );
    expect(templateDoc(editor, template(createEnvelope(doc(p('Kept')))), 2, null)).toMatchObject(doc(p('Kept')));
  });

  it('is lowered to the schema it is given by itself, not only by the editor it is pasted into', () => {
    const sample = SCHEMA_2_SAMPLES.find(({ name }) => name === 'steps');
    const content = sample?.doc ?? doc();
    expect(requiredSchema(content)).toBe(2);

    // This editor has no schema ceiling of its own to lower a paste with.
    const lowered = templateDoc(editor, template(content), 1, null);
    expect(requiredSchema(lowered ?? doc())).toBe(1);
    expect(JSON.stringify(lowered)).toContain(`"type":"${sample?.keeps}"`);
  });

  it('is nothing for one written for a newer schema than this build reads, which it would put in only in part', () => {
    const newer = createEnvelope(doc(heading('Plan'), p('Monday')), SCHEMA_VERSION + 1);

    expect(templateDoc(editor, template(newer), 2, null)).toBeNull();
    // This build's own schema, and an older one, are read.
    expect(templateDoc(editor, template({ ...newer, schema: SCHEMA_VERSION }), 2, null)).not.toBeNull();
    expect(templateDoc(editor, template({ ...newer, schema: 1 }), 2, null)).not.toBeNull();
  });

  it('is nothing for what holds no blocks to put in: empty lines alone, or what is no document', () => {
    expect(templateDoc(editor, template(doc(p(), p('  '))), 2, null)).toBeNull();
    expect(templateDoc(editor, template(doc()), 2, null)).toBeNull();
    expect(templateDoc(editor, template({ type: 'chart', points: [1, 2] }), 2, null)).toBeNull();
    // A line holding a chip alone is something.
    expect(
      templateDoc(
        editor,
        template(doc({ type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'an' } }] })),
        2,
        null,
      ),
    ).not.toBeNull();
  });

  it("is Markdown read through the host's Markdown with its chips, or nothing without it", () => {
    const written = template('Ask [An Nguyễn](user:an) by [Tue 22 Dec 2026](date:2026-12-22).');

    expect(templateDoc(editor, written, 2, markdown)).toMatchObject(
      doc({
        type: 'paragraph',
        content: [
          text('Ask '),
          { type: 'mention', attrs: { id: 'an', label: 'An Nguyễn', kind: 'user' } },
          text(' by '),
          { type: 'mention', attrs: { id: '2026-12-22', kind: 'date' } },
          text('.'),
        ],
      }),
    );
    expect(templateDoc(editor, written, 2, null)).toBeNull();
    // A host's Markdown that throws reads nothing.
    const broken = {
      ...markdown,
      markdownToDoc: () => {
        throw new Error('broken');
      },
    };
    expect(templateDoc(editor, written, 2, broken)).toBeNull();
  });

  it('is cleaned as a paste of it would be: its links, media sources and embeds checked as a paste checks them', () => {
    const link = (words: string, href: string): JSONContent => ({
      type: 'text',
      text: words,
      marks: [{ type: 'link', attrs: { href } }],
    });
    const image = (src: string): JSONContent => ({ type: 'image', attrs: { src, alt: 'A picture' } });
    const embed = (provider: string, url: string | null): JSONContent => ({
      type: 'embed',
      attrs: { provider, providerId: 'x1', url },
    });
    const hostile = doc(
      {
        type: 'paragraph',
        content: [link('Unsafe', 'javascript:alert(1)'), text(' and '), link('bare', 'example.com')],
      },
      image('javascript:alert(1)'),
      image('https://cdn.example.com/a.png'),
      embed('nowhere', 'javascript:alert(1)'),
      embed('nowhere', 'https://nowhere.example/x1'),
      embed(`  ${'far-'.repeat(10)}away  `, 'https://far.example/x1'),
      { type: 'file', attrs: { src: 'javascript:alert(1)', name: 'notes.txt' } },
      // Its words as written, spaces and all, as a paste of the editor's own copy keeps them.
      p('Kept  as written '),
    );
    const cleaned = (...content: JSONContent[]) => editor.schema.nodeFromJSON(doc(...content)).toJSON();

    expect(templateDoc(editor, template(hostile), 2, null)).toEqual(
      cleaned(
        { type: 'paragraph', content: [text('Unsafe and '), link('bare', 'https://example.com')] },
        // The picture with an unsafe source goes; the embed stays without its unsafe address.
        image('https://cdn.example.com/a.png'),
        embed('nowhere', null),
        // A provider the editor does not know stays, as a paste keeps it, and draws as its link;
        // a provider's name is trimmed and cut to 32 characters.
        embed('nowhere', 'https://nowhere.example/x1'),
        embed('far-'.repeat(8), 'https://far.example/x1'),
        // A file with an unsafe address is left as its name.
        p('notes.txt'),
        p('Kept  as written '),
      ),
    );
  });

  it('is cleaned the same way when written in Markdown', () => {
    const written = template(
      '[Bare](example.com) and ![A picture](javascript:alert(1))\n\n![A picture](https://cdn.example.com/a.png)',
    );

    // A picture with an unsafe source is left as its words, as Markdown reads one.
    expect(templateDoc(editor, written, 2, markdown)).toEqual(
      editor.schema
        .nodeFromJSON(
          doc(
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Bare', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
                text(' and A picture'),
              ],
            },
            { type: 'image', attrs: { src: 'https://cdn.example.com/a.png', alt: 'A picture' } },
          ),
        )
        .toJSON(),
    );
  });

  it("loads the host's Markdown once per loader, and asks again after a failure", async () => {
    const loader = vi.fn(() => Promise.reject(new Error('offline')));
    await expect(loadMarkdown(loader)).rejects.toThrow('offline');
    loader.mockImplementation(() => Promise.resolve(markdown) as never);

    const [first, second] = await Promise.all([loadMarkdown(loader), loadMarkdown(loader)]);
    expect(first).toBe(markdown);
    expect(second).toBe(markdown);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

// The rest of the rule is the insert sheet's (insert-block.spec.ts), and the
// sheet's whole path is use-templates.spec.ts's: here, where a run of blocks
// lands inside other blocks.
describe('a template put in', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editor.destroy();
  });

  /** The fixtures end in a line of text, or Tiptap's TrailingNode would add an empty one. */
  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions({}), ...extra],
      content: doc(...content),
    });

    return editor;
  };
  // What a test adds to the editor: none, but for the filter that drops every change.
  let extra: Extension[] = [];
  beforeEach(() => {
    extra = [];
  });
  const put = (at: number, content: JSONContent) =>
    insertTemplate(editor as unknown as ReactEditor, content, { from: at, to: at }, 2);
  const written = (...content: JSONContent[]) => editor.schema.nodeFromJSON(doc(...content)).toJSON();
  const RUN = doc(heading('Plan'), p('Monday'));

  /** A list of `type` with an item for each run of blocks. */
  const list = (type: string, ...items: JSONContent[][]): JSONContent => ({
    type,
    content: items.map((content) => ({ type: type === 'taskList' ? 'taskItem' : 'listItem', content })),
  });

  it('goes after the whole list it was asked from, never into an item: the outermost one, from a list in it', () => {
    for (const type of ['bulletList', 'orderedList', 'taskList']) {
      const items = list(type, [p('Milk')], [p('Bread')]);
      create(items, p('End'));
      // The list at 0, its first item at 1, "Milk" from 3.
      expect(put(5, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(items, heading('Plan'), p('Monday'), p('End')));
      editor.destroy();
    }

    const nested = list('bulletList', [p('Item'), list('orderedList', [p('Nested')])]);
    create(nested, p('End'));
    // The outer list at 0, its item at 1, "Item" from 3; the inner list at 8, its item at 9, "Nested" from 11.
    expect(put(13, RUN)).toBe(true);
    expect(editor.getJSON()).toEqual(written(nested, heading('Plan'), p('Monday'), p('End')));
  });

  describe('from a list item that holds nothing but an empty line', () => {
    const PLAN = [heading('Plan'), p('Monday')];
    /** "/temp" typed in a line from `from`, taken out first, as "/" leaves it to insertTemplate. */
    const slash = (from: number) =>
      insertTemplate(editor as unknown as ReactEditor, RUN, { from, to: from + '/temp'.length }, 2);

    it('takes the item out: the only one with its list, the template in its place; a middle one; the last one', () => {
      // The list at 0, its item at 1, the empty line at 2.
      create(list('bulletList', [p()]), p('End'));
      expect(put(3, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(...PLAN, p('End')));
      editor.destroy();

      // "Milk"'s item at 1, the empty one at 9, its line at 10.
      create(list('bulletList', [p('Milk')], [p()], [p('Bread')]), p('End'));
      expect(put(11, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(list('bulletList', [p('Milk')], [p('Bread')]), ...PLAN, p('End')));
      editor.destroy();

      // "Bread"'s item at 9, the empty one at 18, its line at 19.
      create(list('bulletList', [p('Milk')], [p('Bread')], [p()]), p('End'));
      expect(put(20, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(list('bulletList', [p('Milk')], [p('Bread')]), ...PLAN, p('End')));
    });

    it('takes a nested list out of the item it is in, which stays, once its only item goes', () => {
      create(list('bulletList', [p('Item'), list('orderedList', [p()])]), p('End'));
      // The outer list at 0, its item at 1, "Item" from 3; the inner list at 8, its item at 9, its line at 10.
      expect(put(11, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(list('bulletList', [p('Item')]), ...PLAN, p('End')));
    });

    it('takes it out after "+" from an item that was already empty, as after "/" from one that held only "/temp"', () => {
      // The second item's line at 10.
      create(list('bulletList', [p('Milk')], [p()]), p('End'));
      expect(put(11, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(list('bulletList', [p('Milk')]), ...PLAN, p('End')));
      editor.destroy();

      create(list('bulletList', [p('Milk')], [p('/temp')]), p('End'));
      expect(slash(11)).toBe(true);
      expect(editor.getJSON()).toEqual(written(list('bulletList', [p('Milk')]), ...PLAN, p('End')));
    });

    it('leaves an item with anything else: items under it, a chip in its line, words before "/temp"', () => {
      const parent = list('bulletList', [p(), list('bulletList', [p('Child')])]);
      create(parent, p('End'));
      // Its empty line at 2, the items under it from 4.
      expect(put(3, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(parent, ...PLAN, p('End')));
      editor.destroy();

      const chip = { type: 'mention', attrs: { id: 'an', label: 'An Nguyễn', kind: 'user' } };
      const chipped = list('bulletList', [p('Milk')], [{ type: 'paragraph', content: [chip] }]);
      create(chipped, p('End'));
      // The chip from 11 to 12.
      expect(put(12, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(chipped, ...PLAN, p('End')));
      editor.destroy();

      create(list('bulletList', [p('Milk /temp')]), p('End'));
      expect(slash(8)).toBe(true);
      expect(editor.getJSON()).toEqual(written(list('bulletList', [p('Milk ')]), ...PLAN, p('End')));
    });

    it('leaves an empty cell and an empty slide as they are; a list alone in a cell leaves it an empty line', () => {
      const table = (...content: JSONContent[]): JSONContent => ({
        type: 'table',
        content: [{ type: 'tableRow', content: [{ type: 'tableCell', content }] }],
      });
      // The table at 0, its row at 1, its cell at 2, the cell's line at 3.
      create(table(p()), p('End'));
      expect(put(4, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(table(p()), ...PLAN, p('End')));
      editor.destroy();

      // The slider at 0, "Slide" from 2, the empty slide at 8.
      const slider: JSONContent = { type: 'carousel', content: [p('Slide'), p()] };
      create(slider, p('End'));
      expect(put(9, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(slider, ...PLAN, p('End')));
      editor.destroy();

      // The list at 3, its item at 4, its line at 5.
      create(table(list('bulletList', [p()])), p('End'));
      expect(put(6, RUN)).toBe(true);
      expect(editor.getJSON()).toEqual(written(table(p()), ...PLAN, p('End')));
    });

    it.each(['bulletList', 'orderedList', 'taskList'])(
      'brings the item back on one Undo, with the "/temp" typed in it: %s',
      (type) => {
        // A to-do ticked counts as empty too.
        const item = (line: JSONContent, checked = false): JSONContent =>
          type === 'taskList'
            ? { type: 'taskItem', attrs: { checked }, content: [line] }
            : { type: 'listItem', content: [line] };
        create({ type, content: [item(p('Milk')), item(p('/temp'), true)] }, p('End'));
        const before = editor.getJSON();
        expect(slash(11)).toBe(true);
        expect(editor.getJSON()).toEqual(written({ type, content: [item(p('Milk'))] }, ...PLAN, p('End')));

        expect(editor.commands.undo()).toBe(true);
        expect(editor.getJSON()).toEqual(before);
      },
    );
  });

  it('goes after the whole table it was asked from, never into a cell, though it holds no table', () => {
    const table: JSONContent = {
      type: 'table',
      content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('Cell')] }] }],
    };
    create(table, p('End'));
    // The table at 0, its row at 1, its cell at 2, "Cell" from 4.
    expect(put(5, RUN)).toBe(true);

    expect(editor.getJSON()).toEqual(written(table, heading('Plan'), p('Monday'), p('End')));
  });

  it('goes after the whole image slider it was asked from, never in as slides, though its lines could be ones', () => {
    const slider: JSONContent = { type: 'carousel', content: [p('Slide')] };
    create(slider, p('End'));
    // The slider at 0, its line at 1, "Slide" from 2.
    expect(put(4, doc(p('Monday'), p('Tuesday')))).toBe(true);

    expect(editor.getJSON()).toEqual(written(slider, p('Monday'), p('Tuesday'), p('End')));
  });

  it('stays in the callout it was asked from, after the line, or after a whole list in it', () => {
    create({ type: 'callout', content: [p('Note')] }, p('End'));
    expect(put(3, RUN)).toBe(true);
    expect(editor.getJSON()).toEqual(
      written({ type: 'callout', content: [p('Note'), heading('Plan'), p('Monday')] }, p('End')),
    );
    editor.destroy();

    const items = list('bulletList', [p('Item')]);
    create({ type: 'callout', content: [items] }, p('End'));
    // The callout at 0, its list at 1, the item at 2, "Item" from 4.
    expect(put(5, RUN)).toBe(true);
    expect(editor.getJSON()).toEqual(
      written({ type: 'callout', content: [items, heading('Plan'), p('Monday')] }, p('End')),
    );
  });

  it("goes after a collapsible section from its title, never in the title's place once it is empty", () => {
    const section = (title: string): JSONContent => ({
      type: 'details',
      attrs: { open: true },
      content: [
        title ? { type: 'detailsSummary', content: [text(title)] } : { type: 'detailsSummary' },
        { type: 'detailsContent', content: [p('Inside')] },
      ],
    });
    create(section('/temp'), p('End'));
    // The section at 0, its title at 1: "/temp" from 2 to 7, taken out first.
    expect(insertTemplate(editor as unknown as ReactEditor, RUN, { from: 2, to: 7 }, 2)).toBe(true);

    expect(editor.getJSON()).toEqual(written(section(''), heading('Plan'), p('Monday'), p('End')));
  });

  it('puts the caret at the end of what went in', () => {
    create(p('Before'), p('After'));
    put(3, RUN);

    expect(editor.state.selection.$from.parent.textContent).toBe('Monday');
    expect(editor.state.selection.$from.parentOffset).toBe('Monday'.length);
  });

  it('says nothing went in when the editor drops the change, as a filter may', () => {
    extra = [
      Extension.create({
        name: 'dropsChanges',
        addProseMirrorPlugins: () => [new Plugin({ filterTransaction: (tr) => !tr.docChanged })],
      }),
    ];
    create(p('Before'));
    const before = editor.state.doc;

    expect(put(3, RUN)).toBe(false);
    expect(editor.state.doc).toBe(before);
  });

  it('puts nothing in that the schema cannot build, and says so', () => {
    create(p('Before'));
    const before = editor.state.doc;

    expect(put(3, doc({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'paragraph' }] }))).toBe(false);
    expect(editor.state.doc).toBe(before);
  });
});
