// @vitest-environment jsdom
import type { JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  contentToDoc,
  createEnvelope,
  docMentionIds,
  docToHtml,
  getEditorSchema,
  htmlToDoc,
  isChosenTextColor,
  PALETTE_COLORS,
  paletteToken,
  textToDoc,
  yooptaFromHtml,
  yooptaToDoc,
} from '../src/index.js';
import { el, mention, RICH, text, yoopta, yooptaHtml } from './fixtures.js';

const paragraphs = (...lines: string[]): JSONContent => ({
  type: 'doc',
  content: lines.map((line) =>
    line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' },
  ),
});

type MarkJson = NonNullable<JSONContent['marks']>[number];

/** Drops every node and mark attribute that holds the schema's default. */
function withoutDefaults(node: JSONContent): JSONContent {
  const schema = getEditorSchema();
  const prune = (attrs: Record<string, unknown> | undefined, specs: Record<string, { default?: unknown }>) =>
    Object.fromEntries(
      Object.entries(attrs ?? {}).filter(
        ([key, value]) => JSON.stringify(value) !== JSON.stringify(specs[key]?.default ?? null),
      ),
    );
  const { attrs, marks, content, ...rest } = node;
  const kept = prune(attrs, schema.nodes[node.type ?? '']?.spec.attrs ?? {});
  return {
    ...rest,
    ...(Object.keys(kept).length > 0 ? { attrs: kept } : {}),
    ...(marks
      ? {
          marks: marks.map((mark: MarkJson) => {
            const markAttrs = prune(mark.attrs, schema.marks[mark.type]?.spec.attrs ?? {});
            return Object.keys(markAttrs).length > 0 ? { type: mark.type, attrs: markAttrs } : { type: mark.type };
          }),
        }
      : {}),
    ...(content ? { content: content.map(withoutDefaults) } : {}),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('yooptaFromHtml', () => {
  const value = yoopta([{ type: 'Paragraph', value: [el('paragraph', [text('Gửi '), mention('u-1', 'An')])] }]);

  it('reads the JSON blob Yoopta embeds, keyed by block id', () => {
    expect(yooptaFromHtml(yooptaHtml(value))).toEqual(value);
  });

  it('decodes each entity once', () => {
    const tricky = yoopta([{ type: 'Paragraph', value: [el('paragraph', [text('a &quot; b < c > "d" & e')])] }]);
    expect(yooptaFromHtml(yooptaHtml(tricky))).toEqual(tricky);
  });

  it('keeps only blocks worth restoring, and gives up on bad blobs', () => {
    const blocks = [
      { id: 'ok', type: 'Paragraph', value: [el('paragraph', [text('x')])], meta: { order: 0 } },
      { id: '', type: 'Paragraph', value: [el('paragraph', [text('no id')])] },
      { id: 'empty', type: 'Paragraph', value: [] },
      {
        id: 'order',
        type: 'Paragraph',
        value: [el('paragraph', [text('y')])],
        meta: { order: 'x' },
      },
    ];
    const html = `<body data-yoopta-json='${JSON.stringify({ blocks })}'></body>`;
    expect(Object.keys(yooptaFromHtml(html) ?? {})).toEqual(['ok']);

    expect(yooptaFromHtml('<p>no blob</p>')).toBeNull();
    expect(yooptaFromHtml('<body data-yoopta-json="{not json"></body>')).toBeNull();
    expect(yooptaFromHtml('<body data-yoopta-json="{&quot;blocks&quot;:[]}"></body>')).toBeNull();
    expect(yooptaFromHtml(`<body data-yoopta-json="x">${' '.repeat(5_000_001)}</body>`)).toBeNull();
  });
});

describe('textToDoc', () => {
  it('makes one paragraph per line and trims blank lines at the ends', () => {
    expect(textToDoc('\r\n  \nMột\r\n\nHai\n\n')).toEqual(paragraphs('Một', '', 'Hai'));
    expect(textToDoc('')).toEqual(paragraphs(''));
  });
});

describe('htmlToDoc', () => {
  it('parses through the schema: unknown markup goes, text stays, URLs are checked', () => {
    const doc = htmlToDoc(
      '<section><p>Một <b>đậm</b></p><script>alert(1)</script>' +
        '<p><a href="javascript:alert(1)">bấm</a> <img src="javascript:x"></p></section>',
    );
    expect(doc).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { textAlign: null, indent: 0 },
          content: [
            { type: 'text', text: 'Một ' },
            { type: 'text', text: 'đậm', marks: [{ type: 'bold' }] },
          ],
        },
        {
          type: 'paragraph',
          attrs: { textAlign: null, indent: 0 },
          // Whitespace at the end of a block collapses, as in HTML.
          content: [{ type: 'text', text: 'bấm' }],
        },
      ],
    });
  });

  it('reads the mention dialect the renderer writes', () => {
    const doc = htmlToDoc('<p>Gửi <span data-mention-id="u-1" data-mention-name="An">@An</span></p>');
    expect(docMentionIds(doc)).toEqual(['u-1']);
  });

  it('reads HTML as text where there is no DOM parser (Node)', () => {
    vi.stubGlobal('DOMParser', undefined);
    expect(htmlToDoc('<p>Một</p><p>Hai &amp; ba</p><script>x()</script><p>Bốn<br>năm</p>')).toEqual(
      paragraphs('Một', 'Hai & ba', 'Bốn', 'năm'),
    );
  });

  it("parses the renderer's own HTML back to the same document, colours as their token", () => {
    // Colours travel as palette tokens: one off the palette comes back as its
    // nearest token's value.
    const tokens = (node: JSONContent): JSONContent => ({
      ...node,
      ...(node.marks
        ? {
            marks: node.marks.map((mark: MarkJson) =>
              mark.attrs?.['color'] ? { ...mark, attrs: { color: paletteToken(mark.attrs['color']) } } : mark,
            ),
          }
        : {}),
      ...(node.content ? { content: node.content.map(tokens) } : {}),
    });
    const { doc } = yooptaToDoc(yoopta(RICH));
    expect(withoutDefaults(tokens(htmlToDoc(docToHtml(doc))))).toEqual(withoutDefaults(tokens(doc)));
  });
});

describe('the colours of HTML', () => {
  const marksOf = (html: string) =>
    (htmlToDoc(html).content?.[0]?.content ?? []).map(({ text: words, marks = [] }) => [
      words,
      ...marks.map(({ type, attrs }) => (attrs ? `${type} ${paletteToken(attrs['color'])}` : type)).sort(),
    ]);

  it('are read off a page that shows a document by its classes, in whichever colours it draws them', () => {
    expect(
      marksOf(
        '<p><span class="zdoc-color-gray" style="font-size: 15px">một</span> <span class="zdoc-color-red" style="color: rgb(248, 113, 113)">hai</span> <mark class="zdoc-highlight-green" style="background-color: rgb(20, 83, 45)">ba</mark></p>',
      ),
    ).toEqual([['một', 'textStyle gray'], [' '], ['hai', 'textStyle red'], [' '], ['ba', 'highlight green']]);
  });

  it('are no mark where a span names none, whatever else its style says', () => {
    expect(
      marksOf(
        '<p><span style="font-size: 15px">một</span> <span style="font-weight: 700"><span style="color: red; color: #DC2626">hai</span></span> <span style="color: #DC2626"><span style="font-size: 15px">ba</span></span></p>',
      ),
    ).toEqual([['một '], ['hai', 'bold', 'textStyle red'], [' '], ['ba', 'textStyle red']]);
  });

  it('are told from the one a page draws all its text in', () => {
    // Dark pages' text, light pages', and what is written beside it in small print.
    const pages = [
      'rgb(230, 237, 243)',
      '#fff',
      'rgb(31, 35, 40)',
      '#000000',
      '#081B3A',
      'rgb(101, 104, 108)',
      'hsl(0 0% 40%)',
    ];
    expect(pages.filter(isChosenTextColor)).toEqual([]);
    expect(['', 'inherit', 'black', 'var(--text)', 'oklch(0.7 0.1 20)'].filter(isChosenTextColor)).toEqual([]);

    const chosen = [
      'rgb(248, 113, 113)',
      '#1F4E79',
      'red',
      'hsl(30 50% 30%)',
      PALETTE_COLORS.gray.text,
      'rgb(107, 114, 128)',
    ];
    expect(chosen.filter((color) => !isChosenTextColor(color))).toEqual([]);
  });
});

describe('contentToDoc', () => {
  const value = yoopta([{ type: 'Paragraph', value: [el('paragraph', [text('Gửi '), mention('u-1', 'An')])] }]);
  const converted = yooptaToDoc(value).doc;

  it.each([
    ['a zdoc envelope', createEnvelope(converted), 'zdoc'],
    ['a bare document', converted, 'pm'],
    ['a Yoopta value', value, 'yoopta'],
    ["Yoopta's HTML, through its blob", yooptaHtml(value), 'yoopta-html'],
  ])('reads %s', (_label, stored, source) => {
    const result = contentToDoc(stored);
    expect(result.source).toBe(source);
    expect(withoutDefaults(result.doc)).toEqual(withoutDefaults(converted));
  });

  it('reads blob-less HTML and plain text', () => {
    expect(contentToDoc('<p>Một</p><p>Hai</p>')).toMatchObject({ source: 'html' });
    expect(withoutDefaults(contentToDoc('<p>Một</p><p>Hai</p>').doc)).toEqual(paragraphs('Một', 'Hai'));
    expect(contentToDoc('Một\nHai')).toEqual({
      doc: paragraphs('Một', 'Hai'),
      source: 'text',
      report: { degraded: {}, dropped: {} },
      repaired: false,
      schema: null,
      newer: false,
    });
  });

  it('stamps an envelope from the document as the schema reads it', () => {
    // A stray attribute from some extension, which no reader keeps, stamps nothing newer.
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { dir: 'auto', 'data-x': 1 },
          content: [{ type: 'text', text: 'x' }],
        },
      ],
    };
    expect(createEnvelope(doc).schema).toBe(1);
    expect(createEnvelope(doc, 2).schema).toBe(2);
  });

  it('says which schema a stored value was written for, and whether it is newer', () => {
    const doc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
    };

    expect(contentToDoc({ format: 'zdoc', v: 1, schema: 1, doc })).toEqual(
      expect.objectContaining({ schema: 1, newer: false }),
    );
    expect(contentToDoc({ format: 'zdoc', v: 1, schema: 99, doc })).toEqual(
      expect.objectContaining({ schema: 99, newer: true }),
    );
    expect(contentToDoc('<div data-zdoc-schema="99"><p>x</p></div>')).toEqual(
      expect.objectContaining({ schema: 99, newer: true }),
    );
    expect(contentToDoc(doc)).toEqual(expect.objectContaining({ schema: null, newer: false }));
    // Only the editor's own wrapper declares a schema, not the attribute anywhere else.
    expect(contentToDoc('<p>x</p><div data-zdoc-schema="99"></div>')).toEqual(
      expect.objectContaining({ schema: null, newer: false }),
    );
    expect(contentToDoc('\n <div data-zdoc-schema="2"><p>x</p></div>')).toEqual(
      expect.objectContaining({ schema: 2, newer: false }),
    );
    expect(contentToDoc('chữ thường')).toEqual(expect.objectContaining({ schema: null, newer: false }));
  });

  it('repairs a stored document that does not fit the schema', () => {
    const result = contentToDoc({
      type: 'doc',
      content: [{ type: 'mystery', content: [{ type: 'text', text: 'kept' }] }],
    });
    expect(result).toMatchObject({ source: 'pm', repaired: true });
    expect(JSON.stringify(result.doc)).toContain('kept');
  });

  it.each([
    ['nothing', null, 'empty'],
    ['an empty string', '  ', 'empty'],
    ['an empty Yoopta value', {}, 'empty'],
    ['a number', 42, 'unknown'],
    ['an array', [1, 2], 'unknown'],
  ])('turns %s into an empty document', (_label, stored, source) => {
    expect(contentToDoc(stored)).toEqual({
      doc: { type: 'doc', content: [{ type: 'paragraph' }] },
      source,
      report: { degraded: {}, dropped: {} },
      repaired: false,
      schema: null,
      newer: false,
    });
  });
});
