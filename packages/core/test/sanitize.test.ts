// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { toValidDoc } from '../src/index.js';

type Json = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: Json[];
  [key: string]: unknown;
};

/** toJSON() spells out every default attribute; drop those so expectations stay readable. */
function withoutDefaults(node: Json): Json {
  const { attrs, content, ...rest } = node;
  const kept = Object.fromEntries(
    Object.entries(attrs ?? {}).filter(
      ([, value]) => value !== null && value !== 0 && value !== false && value !== 'default',
    ),
  );
  return {
    ...rest,
    ...(Object.keys(kept).length > 0 ? { attrs: kept } : {}),
    ...(content ? { content: content.map(withoutDefaults) } : {}),
  };
}

const json = (input: unknown) => withoutDefaults(toValidDoc(input).doc.toJSON() as Json);

describe('toValidDoc', () => {
  it('passes a valid document through untouched', () => {
    const doc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ok' }] }],
    };
    const result = toValidDoc(doc);

    expect(result.repaired).toBe(false);
    expect(withoutDefaults(result.doc.toJSON() as Json)).toEqual(doc);
  });

  it('keeps the text of a node type this schema does not know', () => {
    const result = toValidDoc({
      type: 'doc',
      content: [
        {
          type: 'poll',
          content: [{ type: 'pollOption', content: [{ type: 'text', text: 'Yes' }] }],
        },
      ],
    });

    expect(result.repaired).toBe(true);
    expect(withoutDefaults(result.doc.toJSON() as Json)).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Yes' }] }],
    });
  });

  it('unwraps a container this schema does not know, keeping its media and marks', () => {
    // As a newer schema's block would arrive: its content survives.
    const result = toValidDoc({
      type: 'doc',
      content: [
        {
          type: 'gallery',
          attrs: { layout: 'grid' },
          content: [
            { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' } },
            {
              type: 'caption',
              content: [{ type: 'text', text: 'Ảnh', marks: [{ type: 'bold' }] }],
            },
          ],
        },
      ],
    });

    expect(result.repaired).toBe(true);
    expect(json(result.doc.toJSON())).toEqual({
      type: 'doc',
      content: [
        { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' } },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Ảnh', marks: [{ type: 'bold' }] }],
        },
      ],
    });
  });

  it("gives a table's stray paragraphs a row and a cell each", () => {
    const result = toValidDoc({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'again' }] },
          ],
        },
      ],
    });

    expect(result.repaired).toBe(true);
    const table = result.doc.firstChild;
    expect(table?.type.name).toBe('table');
    expect(table?.childCount).toBe(2);
    expect(table?.textBetween(0, table.content.size, '|')).toBe('Hello|again');
  });

  it('keeps a word whole when a node falls back to its text', () => {
    // A tab with a second title cannot be built: it keeps only its words.
    // "Hel" (bold) and "lo" are one word, the title after it another.
    const tab = (content: Json[]): Json => ({ type: 'tabs', content: [{ type: 'tab', content }] });
    const result = toValidDoc({
      type: 'doc',
      content: [
        tab([
          { type: 'tabTitle', content: [{ type: 'text', text: 'A' }] },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Hel', marks: [{ type: 'bold' }] },
              { type: 'text', text: 'lo' },
              { type: 'hardBreak' },
              { type: 'text', text: 'there' },
            ],
          },
          { type: 'tabTitle', content: [{ type: 'text', text: 'again' }] },
        ]),
      ],
    });

    expect(result.repaired).toBe(true);
    expect(result.doc.textContent).toBe('A Hello there again');
  });

  describe('a block out of place', () => {
    const p = (text: string): Json => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const tabTitle = (text: string): Json => ({
      type: 'tabTitle',
      content: [{ type: 'text', text }],
    });
    const types = (input: Json[]) =>
      json({ type: 'doc', content: input }).content?.map((node) => node.type);

    it('never empties the document: a tab among paragraphs is kept, in tabs', () => {
      const result = toValidDoc({
        type: 'doc',
        content: [
          p('Keep me'),
          { type: 'tab', content: [tabTitle('Tab'), p('Panel')] },
          p('And me'),
        ],
      });

      expect(result.repaired).toBe(true);
      expect(result.doc.childCount).toBe(3);
      expect(result.doc.child(0).textContent).toBe('Keep me');
      expect(result.doc.child(1).type.name).toBe('tabs');
      expect(result.doc.child(1).textBetween(0, result.doc.child(1).content.size, '|')).toBe(
        'Tab|Panel',
      );
      expect(result.doc.child(2).textContent).toBe('And me');
    });

    it('reads a stray title as a paragraph, its mention kept', () => {
      const mention = { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } };
      const doc = json({
        type: 'doc',
        content: [
          { type: 'stepTitle', content: [{ type: 'text', text: 'Bước ' }, mention] },
          tabTitle('Tiêu đề'),
        ],
      });

      expect(doc.content).toEqual([
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Bước ' },
            { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } },
          ],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'Tiêu đề' }] },
      ]);
    });

    it('puts list items in a list, rows in a table, a panel in details', () => {
      expect(
        types([
          { type: 'listItem', content: [p('a')] },
          { type: 'taskItem', attrs: { checked: true }, content: [p('b')] },
          { type: 'tableRow', content: [{ type: 'tableCell', content: [p('c')] }] },
          { type: 'detailsContent', content: [p('d')] },
          {
            type: 'step',
            content: [{ type: 'stepTitle', content: [{ type: 'text', text: 'e' }] }, p('f')],
          },
        ]),
      ).toEqual(['bulletList', 'taskList', 'table', 'details', 'steps']);
    });

    it('unwraps what an unknown wrapper passes up, at any depth', () => {
      const doc = toValidDoc({
        type: 'doc',
        content: [
          p('Trước'),
          {
            type: 'futureColumns',
            content: [{ type: 'listItem', content: [p('một')] }, tabTitle('hai')],
          },
          { type: 'blockquote', content: [{ type: 'tab', content: [tabTitle('ba'), p('bốn')] }] },
        ],
      }).doc;

      expect(doc.textBetween(0, doc.content.size, '|')).toBe('Trước|một|hai|ba|bốn');
      expect(doc.child(1).type.name).toBe('bulletList');
      expect(doc.child(3).type.name).toBe('blockquote');
      expect(doc.child(3).firstChild?.type.name).toBe('tabs');
    });

    it('turns a heading into a paragraph where only paragraphs go (a carousel slide)', () => {
      const doc = json({
        type: 'doc',
        content: [
          {
            type: 'carousel',
            content: [
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Slide' }] },
            ],
          },
        ],
      });

      expect(doc.content?.[0]?.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Slide' }] },
      ]);
    });
  });

  it('keeps the words a node that holds none was given, after it', () => {
    const caption = { type: 'text', text: 'Caption here' };
    const doc = json({
      type: 'doc',
      content: [
        { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' }, content: [caption] },
        {
          type: 'file',
          attrs: { src: 'https://cdn.zira.app/f.pdf', name: 'f.pdf' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Trong tệp' }] }],
        },
        { type: 'horizontalRule', content: [{ type: 'text', text: 'Giữa' }] },
        {
          type: 'paragraph',
          content: [
            {
              type: 'mention',
              attrs: { id: 'u-1', label: 'An', kind: 'user' },
              content: [{ type: 'text', text: ' kèm' }],
            },
          ],
        },
      ],
    });

    expect(doc.content?.map((node) => node.type)).toEqual([
      'image',
      'paragraph',
      'file',
      'paragraph',
      'horizontalRule',
      'paragraph',
      'paragraph',
    ]);
    expect(doc.content?.[1]?.content).toEqual([caption]);
    expect(doc.content?.[3]?.content).toEqual([{ type: 'text', text: 'Trong tệp' }]);
    expect(doc.content?.[5]?.content).toEqual([{ type: 'text', text: 'Giữa' }]);
    expect(doc.content?.[6]?.content?.map((node) => node.type)).toEqual(['mention', 'text']);
  });

  it('drops unknown marks and keeps their text', () => {
    expect(
      json({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'x', marks: [{ type: 'sparkle' }, { type: 'bold' }] }],
          },
        ],
      }),
    ).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'bold' }] }] },
      ],
    });
  });

  it('wraps inline content that sits directly in a container', () => {
    expect(
      json({
        type: 'doc',
        content: [{ type: 'blockquote', content: [{ type: 'text', text: 'loose' }] }],
      }),
    ).toEqual({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'loose' }] }],
        },
      ],
    });
  });

  it('reduces blocks nested in a text block to their text', () => {
    expect(
      json({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'inner' }] }],
          },
        ],
      }),
    ).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'inner' }] }],
    });
  });

  it('removes marks a node does not allow, such as marks in code', () => {
    expect(
      json({
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            content: [{ type: 'text', text: 'x()', marks: [{ type: 'bold' }] }],
          },
          { type: 'poll' }, // forces the repair path for the whole document
        ],
      }),
    ).toEqual({
      type: 'doc',
      content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'x()' }] }],
    });
  });

  it('fills required structure that is missing', () => {
    expect(
      json({ type: 'doc', content: [{ type: 'details', content: [{ type: 'detailsContent' }] }] }),
    ).toMatchObject({
      type: 'doc',
      content: [
        { type: 'details', content: [{ type: 'detailsSummary' }, { type: 'detailsContent' }] },
      ],
    });
  });

  it.each([
    ['null', null],
    ['a string', 'oops'],
    ['a non-doc object', { type: 'paragraph' }],
  ])('returns an empty document for %s', (_label, input) => {
    expect(json(input)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });
});
