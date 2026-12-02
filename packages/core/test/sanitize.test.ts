// @vitest-environment node
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { describe, expect, it } from 'vitest';

import { getEditorSchema, MAX_NESTING, toValidDoc } from '../src/index.js';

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

  it("fits a tab's children in order: a second title out of place reads as a paragraph, the tab kept", () => {
    // "Hel" (bold) and "lo" stay one word.
    const result = toValidDoc({
      type: 'doc',
      content: [
        {
          type: 'tabs',
          content: [
            {
              type: 'tab',
              content: [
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
              ],
            },
          ],
        },
      ],
    });

    expect(result.repaired).toBe(true);
    const tab = result.doc.child(0).child(0);
    expect(tab.children.map((child) => `${child.type.name}: ${child.textContent}`)).toEqual([
      'tabTitle: A',
      'paragraph: Hellothere',
      'paragraph: again',
    ]);
  });

  it("keeps a node's words, a word split by marks whole and blocks a space apart, when they are all left of it", () => {
    const doc = json({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: { src: 'https://cdn.zira.app/a.png' },
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Hel', marks: [{ type: 'bold' }] },
                { type: 'text', text: 'lo' },
              ],
            },
            { type: 'paragraph', content: [{ type: 'text', text: 'again' }] },
          ],
        },
      ],
    });

    expect(doc.content?.[1]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Hello again' }],
    });
  });

  describe('in content order', () => {
    it('fits a step whose title comes after its body: the step kept, a title before, the stray title a paragraph', () => {
      const doc = json({
        type: 'doc',
        content: [
          {
            type: 'steps',
            content: [
              {
                type: 'step',
                content: [
                  { type: 'paragraph', content: [{ type: 'text', text: 'Làm việc này' }] },
                  { type: 'stepTitle', content: [{ type: 'text', text: 'Bước một' }] },
                  {
                    type: 'bulletList',
                    content: [
                      {
                        type: 'listItem',
                        content: [
                          { type: 'paragraph', content: [{ type: 'text', text: 'chi tiết' }] },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });

      const step = doc.content?.[0]?.content?.[0];
      expect(step?.content?.map((child) => child.type)).toEqual([
        'stepTitle',
        'paragraph',
        'paragraph',
        'bulletList',
      ]);
      expect(step?.content?.[0]?.content).toBeUndefined();
      expect(step?.content?.[1]?.content).toEqual([{ type: 'text', text: 'Làm việc này' }]);
      expect(step?.content?.[2]?.content).toEqual([{ type: 'text', text: 'Bước một' }]);
    });

    it('hoists an atom with no place in its node to the parent: a video out of a carousel, a picture out of a line', () => {
      const image = { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' } };
      const doc = json({
        type: 'doc',
        content: [
          {
            type: 'carousel',
            content: [
              image,
              { type: 'video', attrs: { src: 'https://cdn.zira.app/v.mp4' } },
              { type: 'paragraph', content: [{ type: 'text', text: 'Trang' }] },
            ],
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Trước' }, image, { type: 'text', text: ' sau' }],
          },
        ],
      });

      expect(doc.content?.map((node) => node.type)).toEqual([
        'carousel',
        'video',
        'paragraph',
        'image',
      ]);
      expect(doc.content?.[0]?.content?.map((node) => node.type)).toEqual(['image', 'paragraph']);
      expect(doc.content?.[2]?.content).toEqual([{ type: 'text', text: 'Trước sau' }]);
    });

    it("hoists a picture out of a step's title into the step, where it may go", () => {
      const doc = json({
        type: 'doc',
        content: [
          {
            type: 'steps',
            content: [
              {
                type: 'step',
                content: [
                  {
                    type: 'stepTitle',
                    content: [
                      { type: 'text', text: 'Bước' },
                      { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });

      const step = doc.content?.[0]?.content?.[0];
      expect(step?.content?.map((child) => child.type)).toEqual(['stepTitle', 'image']);
      expect(step?.content?.[0]?.content).toEqual([{ type: 'text', text: 'Bước' }]);
    });

    it("keeps the details' body in its place, a picture hoisted out of the summary after them", () => {
      const p = (text: string): Json => ({ type: 'paragraph', content: [{ type: 'text', text }] });
      const input = {
        type: 'doc',
        content: [
          {
            type: 'details',
            content: [
              {
                type: 'detailsSummary',
                content: [
                  { type: 'text', text: 'Tóm tắt' },
                  { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' } },
                ],
              },
              { type: 'detailsContent', content: [p('Một'), p('Hai')] },
            ],
          },
        ],
      };
      const doc = json(input);

      expect(doc.content?.map((node) => node.type)).toEqual(['details', 'image']);
      expect(doc.content?.[0]?.content).toEqual([
        { type: 'detailsSummary', content: [{ type: 'text', text: 'Tóm tắt' }] },
        { type: 'detailsContent', content: [p('Một'), p('Hai')] },
      ]);
      expect(toValidDoc(toValidDoc(input).doc.toJSON()).repaired).toBe(false);
    });
  });

  describe('nested deeply', () => {
    const p = (text: string): Json => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    /** `type` around `innermost`, `levels` times. */
    const nested = (type: string, levels: number, innermost: Json): Json =>
      Array.from({ length: levels }).reduce<Json>(
        (inner) => ({ type, content: [inner] }),
        innermost,
      );
    /** `levels` blockquotes, one in the other, around a paragraph. */
    const quoted = (levels: number, innermost: Json): Json =>
      nested('blockquote', levels, innermost);
    /** Bullet lists `levels` deep, each item's words "l1", "l2"... before the list it holds. */
    const lists = (levels: number): Json => {
      let list: Json | null = null;
      for (let level = levels; level >= 1; level--) {
        const item: Json = { type: 'listItem', content: [p(`l${level}`), ...(list ? [list] : [])] };
        list = { type: 'bulletList', content: [item] };
      }
      return { type: 'doc', content: list ? [list] : [] };
    };
    /** How deep its deepest node lies, text included: the document's children at 1. */
    const depthOf = (doc: ProseMirrorNode): number => {
      let deepest = 0;
      const pending: [ProseMirrorNode, number][] = [[doc, 0]];
      for (let next = pending.pop(); next; next = pending.pop()) {
        const [node, depth] = next;
        deepest = Math.max(deepest, depth);
        node.forEach((child) => pending.push([child, depth + 1]));
      }
      return deepest;
    };
    const wordsOf = (doc: ProseMirrorNode) =>
      doc
        .textBetween(0, doc.content.size, ' ')
        .split(' ')
        .filter((word) => word !== '');
    /** toValidDoc's result, checked to lie within MAX_NESTING and to pass a second time as it is. */
    const repairedOnce = (input: Json, label = '') => {
      const result = toValidDoc(input);
      const again = toValidDoc(result.doc.toJSON());

      expect(depthOf(result.doc), label).toBeLessThanOrEqual(MAX_NESTING);
      expect(again.repaired, label).toBe(false);
      expect(again.doc.eq(result.doc), label).toBe(true);
      return result;
    };

    it('keeps the words of what lies past MAX_NESTING, never overflowing the stack', () => {
      const words: Json = {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Hel', marks: [{ type: 'bold' }] },
          { type: 'text', text: 'lo' },
        ],
      };
      const result = repairedOnce({
        type: 'doc',
        content: [
          quoted(3000, {
            type: 'bulletList',
            content: [{ type: 'listItem', content: [words, p('there')] }],
          }),
        ],
      });

      expect(result.repaired).toBe(true);
      expect(result.doc.textContent).toBe('Hello there');
    });

    it.each([
      ['lists 64 deep', lists(64)],
      ['lists 80 deep', lists(80)],
      ['a paragraph in 127 quotes', { type: 'doc', content: [quoted(127, p('đáy'))] }],
      // Garbled: a repair gives each level an item, or a row and a cell.
      [
        'a list in a list, 130 deep',
        { type: 'doc', content: [nested('bulletList', 130, p('đáy'))] },
      ],
      ['a table in a table, 130 deep', { type: 'doc', content: [nested('table', 130, p('đáy'))] }],
    ])('repairs %s within MAX_NESTING, keeping every word, to pass again as it is', (_, input) => {
      const result = repairedOnce(input);

      expect(result.repaired).toBe(true);
      expect(wordsOf(result.doc)).toEqual(wordsOf(getEditorSchema().nodeFromJSON(input)));
    });

    it('repairs any node about the cut within MAX_NESTING, to pass again as it is', () => {
      const image = { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' } };
      const types = Object.keys(getEditorSchema().nodes).filter((type) => type !== 'text');
      for (const type of types) {
        for (let levels = MAX_NESTING - 10; levels <= MAX_NESTING + 4; levels++) {
          const input = {
            type: 'doc',
            content: [quoted(levels, { type, content: [p('đáy'), image] })],
          };
          repairedOnce(input, `${type} in ${levels} quotes`);
        }
        repairedOnce({ type: 'doc', content: [nested(type, 150, p('đáy'))] }, `${type} in itself`);
      }
    });

    it('keeps what lies within MAX_NESTING as it is while it repairs something else', () => {
      // "l63", bold, at MAX_NESTING; the paragraph after it has a mark no schema knows.
      const list = JSON.parse(
        JSON.stringify(lists(63).content?.[0]).replace(
          '{"type":"text","text":"l63"}',
          '{"type":"text","text":"l63","marks":[{"type":"bold"}]}',
        ),
      ) as Json;
      const result = repairedOnce({
        type: 'doc',
        content: [
          list,
          {
            type: 'paragraph',
            marks: [{ type: 'mystery' }],
            content: [{ type: 'text', text: 'lạ' }],
          },
        ],
      });

      expect(result.repaired).toBe(true);
      expect(result.doc.firstChild?.eq(getEditorSchema().nodeFromJSON(list))).toBe(true);
      expect(depthOf(result.doc)).toBe(MAX_NESTING);
      expect(result.doc.lastChild?.toJSON()).toEqual(
        getEditorSchema().nodeFromJSON(p('lạ')).toJSON(),
      );
    });

    it('passes a document within MAX_NESTING through as it is', () => {
      // Its text at MAX_NESTING.
      const doc = { type: 'doc', content: [quoted(MAX_NESTING - 2, p('sâu'))] };
      const result = toValidDoc(doc);

      expect(result.repaired).toBe(false);
      expect(result.doc.textContent).toBe('sâu');
    });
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

// --- property: random, garbled documents come out valid, losing nothing -----

/** A small seeded generator (mulberry32): the same documents on every run. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Block atoms: media, a divider, a table of contents. Each must come through. */
const ATOMS = ['image', 'video', 'file', 'embed', 'horizontalRule', 'tableOfContents'];

/**
 * A garbled document: any node type (known or not) in any other, in any
 * order, with text, marks, mentions and junk attributes scattered through.
 */
function garbled(random: () => number): Json {
  const types = [
    ...Object.keys(getEditorSchema().nodes).filter((type) => type !== 'doc' && type !== 'text'),
    'mystery',
  ];
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const words = ['An', 'Bình', 'chữ', 'Đức', 'việc', 'one', 'two'];
  const marks = (): Json[] =>
    random() < 0.3
      ? [
          pick<Json>([
            { type: 'bold' },
            { type: 'italic' },
            { type: 'code' },
            { type: 'link', attrs: { href: 'https://x.example' } },
            { type: 'mystery' },
          ]),
        ]
      : [];
  const node = (depth: number): Json => {
    if (depth > 4 || random() < 0.25) {
      return random() < 0.85
        ? { type: 'text', text: pick(words), marks: marks() }
        : { type: 'mention', attrs: { id: 'u', label: pick(words), kind: 'user' } };
    }
    const type = pick(types);
    const attrs =
      random() < 0.2
        ? pick<Record<string, unknown>>([
            { level: 7 },
            { checked: 'x' },
            { align: 'diagonal' },
            { src: 'https://cdn.zira.app/a.png' },
            { aspect: '2:1' },
          ])
        : undefined;
    return {
      type,
      ...(attrs ? { attrs } : {}),
      content: Array.from({ length: Math.floor(random() * 5) }, () => node(depth + 1)),
    };
  };
  return {
    type: 'doc',
    content: Array.from({ length: 1 + Math.floor(random() * 4) }, () => node(1)),
  };
}

/** The non-space characters of a JSON subtree's words: its texts and its mentions' names, counted. */
function inputCharacters(json: unknown, counts = new Map<string, number>()): Map<string, number> {
  if (typeof json !== 'object' || json === null) return counts;
  const node = json as Json;
  const own =
    typeof node['text'] === 'string'
      ? node['text']
      : node.type === 'mention' && typeof node.attrs?.['label'] === 'string' && node.attrs['label']
      ? `@${node.attrs['label']}`
      : '';
  for (const character of own.replace(/\s+/g, ''))
    counts.set(character, (counts.get(character) ?? 0) + 1);
  for (const child of node.content ?? []) inputCharacters(child, counts);
  return counts;
}

function outputCharacters(doc: ReturnType<typeof toValidDoc>['doc']): Map<string, number> {
  const counts = new Map<string, number>();
  const text = doc.textBetween(0, doc.content.size, ' ', (leaf) => {
    if (leaf.type.name !== 'mention') return '';
    const label = leaf.attrs['label'];
    return typeof label === 'string' && label ? `@${label}` : '';
  });
  for (const character of text.replace(/\s+/g, ''))
    counts.set(character, (counts.get(character) ?? 0) + 1);
  return counts;
}

function count(json: unknown, types: readonly string[]): number {
  if (typeof json !== 'object' || json === null) return 0;
  const node = json as Json;
  return (
    (types.includes(String(node.type)) ? 1 : 0) +
    (node.content ?? []).reduce((sum, child) => sum + count(child, types), 0)
  );
}

describe('toValidDoc on garbled documents', () => {
  // FUZZ_DOCS=40000 for a longer run (read without Node's types, which this package does not load).
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process
    ?.env;
  const runs = Number(env?.['FUZZ_DOCS'] ?? 2000);
  const seed = Number(env?.['FUZZ_SEED'] ?? 31);

  it(`comes out valid, keeps every character and every atom, and needs no second pass (${runs} documents)`, () => {
    const random = seeded(seed);
    const failures: string[] = [];
    for (let index = 0; index < runs && failures.length < 3; index++) {
      const input = garbled(random);
      try {
        const { doc } = toValidDoc(input);
        doc.check();
        const again = toValidDoc(doc.toJSON());
        if (again.repaired || !again.doc.eq(doc))
          failures.push(`#${index}: a second pass changed it`);
        const kept = outputCharacters(doc);
        for (const [character, times] of inputCharacters(input)) {
          if ((kept.get(character) ?? 0) < times) failures.push(`#${index}: lost "${character}"`);
        }
        let atoms = 0;
        doc.descendants((node) => {
          if (ATOMS.includes(node.type.name)) atoms += 1;
        });
        if (atoms !== count(input, ATOMS))
          failures.push(`#${index}: ${count(input, ATOMS)} atoms in, ${atoms} out`);
      } catch (error) {
        failures.push(`#${index}: ${(error as Error).message}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
