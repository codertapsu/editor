import { createSchemaExtensions, docToHtml, requiredSchema } from '@codertapsu/editor-core';
import { SCHEMA_2_SAMPLES, uncoveredSchema2Features } from '@testing/schema-2-samples';
import { Editor, type JSONContent } from '@tiptap/core';
import { ySyncPluginKey } from '@tiptap/y-tiptap';

import { SCHEMA_LOAD, SchemaCeiling } from './schema-ceiling.js';

describe('SchemaCeiling', () => {
  let allowed = 1;
  let editor: Editor;

  const create = (content: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }) => {
    // A test may build more than one: each goes before the next.
    editor?.destroy();
    editor = new Editor({
      element: document.createElement('div'),
      extensions: [...createSchemaExtensions(), SchemaCeiling.configure({ allowed: () => allowed })],
      content,
    });
  };
  /** Pastes as a person does (jsdom has no ClipboardEvent: a plain paste event stands in). */
  const paste = (html: string) =>
    editor.view.pasteHTML(
      html,
      Object.assign(new Event('paste'), { clipboardData: null }) as unknown as ClipboardEvent,
    );
  const types = () => {
    const found: string[] = [];
    editor.state.doc.descendants((node) => {
      found.push(node.type.name);
    });

    return found;
  };

  beforeEach(() => {
    allowed = 1;
  });

  afterEach(() => editor?.destroy());

  it('has a sample of every node and attribute schema 2 added', () => {
    expect(uncoveredSchema2Features()).toEqual([]);
  });

  describe.each(SCHEMA_2_SAMPLES)('$name, pasted', ({ doc, keeps, text }) => {
    it('is lowered to schema 1, its content kept, while schema 2 is not allowed', () => {
      create();
      paste(docToHtml(doc));

      expect(requiredSchema(editor.getJSON())).toBe(1);
      expect(types()).toContain(keeps);
      if (text) {
        expect(editor.getText()).toContain(text);
      }
    });

    it('is kept as it is once schema 2 is allowed', () => {
      allowed = 2;
      create();
      paste(docToHtml(doc));

      expect(requiredSchema(editor.getJSON())).toBe(2);
    });
  });

  it('keeps a pasted table a table, open as pasted, when only its cells are newer', () => {
    create({ type: 'doc', content: [{ type: 'paragraph' }] });
    const html = docToHtml({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: ['Một', 'Hai'].map((value) => ({
                type: 'tableCell',
                attrs: { background: 'yellow' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
              })),
            },
          ],
        },
      ],
    });
    paste(html);

    expect(types().filter((type) => type === 'tableCell')).toHaveLength(2);
    expect(editor.getText()).toContain('Hai');
    expect(requiredSchema(editor.getJSON())).toBe(1);
  });

  it('refuses a change that would write schema 2: an insert, or an attribute set', () => {
    create({
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'https://example.com/a.png' } }, { type: 'paragraph' }],
    });
    const before = editor.getJSON();

    editor.commands.insertContentAt(0, { type: 'horizontalRule', attrs: { variant: 'dotted' } });
    editor.commands.command(({ tr }) => {
      tr.setNodeAttribute(0, 'align', 'center');

      return true;
    });
    editor.chain().setNodeSelection(0).updateAttributes('image', { radius: 20 }).run();

    expect(editor.getJSON()).toEqual(before);
  });

  it('lets through what the room syncs in, and stored content as it is loaded', () => {
    create();
    const tabs = docToHtml(SCHEMA_2_SAMPLES.find(({ name }) => name === 'tabs')?.doc ?? { type: 'doc' });

    const remote = editor.state.tr.insert(0, editor.schema.nodeFromJSON({ type: 'tableOfContents' }));
    remote.setMeta(ySyncPluginKey, { isChangeOrigin: true });
    editor.view.dispatch(remote);
    expect(types()).toContain('tableOfContents');

    editor.chain().setMeta(SCHEMA_LOAD, true).setContent(tabs).run();
    expect(types()).toContain('tabs');
  });

  it('lets typing go on inside content already above the ceiling', () => {
    allowed = 2;
    create(SCHEMA_2_SAMPLES.find(({ name }) => name === 'steps')?.doc);
    allowed = 1;
    let inTitle = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'stepTitle') {
        inTitle = pos + 1;
      }
    });

    editor.chain().insertContentAt(inTitle, 'Rồi ').run();

    expect(editor.getText()).toContain('Rồi Bước một');
  });

  describe('content above the ceiling that the editor already holds', () => {
    const paragraph = (value?: string): JSONContent =>
      value ? { type: 'paragraph', content: [{ type: 'text', text: value }] } : { type: 'paragraph' };
    const cell = (value: string, attrs: Record<string, unknown> = {}): JSONContent => ({
      type: 'tableCell',
      attrs,
      content: [paragraph(value)],
    });
    /** Built while schema 2 was allowed (a note before its raise lands, a composer whose switch went off). */
    const holding = (...content: JSONContent[]) => {
      allowed = 2;
      create({ type: 'doc', content });
      allowed = 1;
    };
    const positions = (type: string) => {
      const found: number[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === type) {
          found.push(pos);
        }
      });

      return found;
    };
    const changes = (act: () => void) => {
      const before = editor.state.doc;
      act();

      return !editor.state.doc.eq(before);
    };

    it('aligns and merges colored cells, and resizes an aligned image, their schema-2 settings kept', () => {
      holding(
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [cell('Một', { background: 'blue' }), cell('Hai', { background: 'blue' })] },
          ],
        },
        { type: 'image', attrs: { src: 'https://example.com/a.png', align: 'center' } },
      );
      const [first = 0, second = 0] = positions('tableCell');

      editor.commands.command(({ tr }) => {
        tr.setNodeMarkup(first, undefined, { ...tr.doc.nodeAt(first)?.attrs, align: 'center' });

        return true;
      });
      expect(editor.state.doc.nodeAt(first)?.attrs).toMatchObject({ align: 'center', background: 'blue' });

      const [image = 0] = positions('image');
      editor.chain().setNodeSelection(image).updateAttributes('image', { width: 200 }).run();
      expect(editor.state.doc.nodeAt(image)?.attrs).toMatchObject({ width: 200, align: 'center' });

      editor.chain().setCellSelection({ anchorCell: first, headCell: second }).mergeCells().run();
      expect(positions('tableCell')).toHaveLength(1);
      expect(editor.state.doc.nodeAt(first)?.attrs).toMatchObject({ colspan: 2, background: 'blue' });
    });

    it('lets Backspace take out a selection that runs into the steps or the tabs it holds', () => {
      const title = (type: 'stepTitle' | 'tabTitle', value: string): JSONContent => ({
        type,
        content: [{ type: 'text', text: value }],
      });
      const steps = {
        type: 'steps',
        content: [{ type: 'step', content: [title('stepTitle', 'Bước một'), paragraph('Làm')] }],
      };
      const tabs = {
        type: 'tabs',
        content: [{ type: 'tab', content: [title('tabTitle', 'Tab một'), paragraph('Trong')] }],
      };

      for (const block of [steps, tabs]) {
        holding(paragraph('Trước'), block);
        // From inside "Trước" to inside the title: the cut closes the step or the tab again.
        const [titleAt = 0] = positions(block === steps ? 'stepTitle' : 'tabTitle');
        editor.commands.setTextSelection({ from: 3, to: titleAt + 3 });

        expect(changes(() => editor.commands.keyboardShortcut('Backspace'))).toBe(true);
        expect(editor.getText()).toContain(block === steps ? 'Trớc một' : 'Trb một');
      }
    });

    it('lets a table repair go through a colored cell', () => {
      // Two columns wide, its colored cell's widths one short: the repair fills them in.
      holding({
        type: 'table',
        content: [
          { type: 'tableRow', content: [cell('Một', { colspan: 2, colwidth: [120], background: 'green' })] },
          { type: 'tableRow', content: [cell('A'), cell('B')] },
        ],
      });

      expect(changes(() => editor.commands.fixTables())).toBe(true);
      expect(editor.state.doc.nodeAt(positions('tableCell')[0] ?? 0)?.attrs).toMatchObject({ background: 'green' });
    });

    it('still brings no schema 2 in where there was none: a plain cell gets no color', () => {
      holding({ type: 'table', content: [{ type: 'tableRow', content: [cell('Một')] }] }, paragraph());
      const [plain = 0] = positions('tableCell');

      expect(
        changes(() =>
          editor.commands.command(({ tr }) => {
            tr.setNodeMarkup(plain, undefined, { ...tr.doc.nodeAt(plain)?.attrs, background: 'red' });

            return true;
          }),
        ),
      ).toBe(false);
    });
  });
});
