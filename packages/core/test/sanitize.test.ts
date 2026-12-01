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

  it('keeps a word whole when a node falls back to its text', () => {
    // A table whose content cannot be made into rows keeps only its words:
    // "Hel" (bold) and "lo" are one word, the second paragraph another.
    const result = toValidDoc({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Hel', marks: [{ type: 'bold' }] },
                { type: 'text', text: 'lo' },
                { type: 'hardBreak' },
                { type: 'text', text: 'there' },
              ],
            },
            { type: 'paragraph', content: [{ type: 'text', text: 'again' }] },
          ],
        },
      ],
    });

    expect(result.repaired).toBe(true);
    expect(result.doc.textContent).toBe('Hello there again');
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
