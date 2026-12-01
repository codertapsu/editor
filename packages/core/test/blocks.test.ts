// The blocks schema 2 added. In jsdom: their HTML is parsed back with a real DOM.
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import {
  docToHtml,
  docToText,
  docToYoopta,
  getEditorSchema,
  htmlToDoc,
  lowerDoc,
  requiredSchema,
  toValidDoc,
  yooptaToDoc,
} from '../src/index.js';
import { el, text, yoopta } from './fixtures.js';

/** The schema's canonical JSON: every attribute present. */
const canonical = (doc: JSONContent) => getEditorSchema().nodeFromJSON(doc).toJSON();

const t = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const image = (src: string): JSONContent => ({ type: 'image', attrs: { src } });

describe('carousel', () => {
  const A = 'https://cdn.zira.app/a.png';
  const B = 'https://cdn.zira.app/b.png';
  const carousel = doc({
    type: 'carousel',
    attrs: { aspect: '16:9' },
    content: [image(A), p(t('Chú thích')), image(B)],
  });

  it('holds images and lines of text, a slide each, and needs schema 2', () => {
    expect(toValidDoc(carousel).repaired).toBe(false);
    expect(requiredSchema(carousel)).toBe(2);
    // Nothing else is a slide.
    expect(
      toValidDoc(doc({ type: 'carousel', content: [{ type: 'blockquote', content: [p(t('x'))] }] }))
        .repaired,
    ).toBe(true);
  });

  it('round-trips through its HTML, stamped schema 2', () => {
    const html = docToHtml(carousel);

    expect(html.startsWith('<div data-zdoc-schema="2">')).toBe(true);
    expect(html).toContain('<div data-type="carousel" data-aspect="16:9">');
    expect(canonical(htmlToDoc(html))).toEqual(canonical(carousel));
  });

  it('lowers to its slides, one after another, for schema 1', () => {
    const lowered = lowerDoc(carousel, 1);

    expect(lowered).toEqual(canonical(doc(image(A), p(t('Chú thích')), image(B))));
    expect(requiredSchema(lowered)).toBe(1);
    expect(lowerDoc(carousel, 2)).toEqual(canonical(carousel));
  });

  it("reads Yoopta's carousel: a slide per image or line, in the slides' order", () => {
    const { doc: converted, report } = yooptaToDoc(
      yoopta([
        {
          type: 'Carousel',
          value: [
            el('carousel-container', [
              el('carousel-list-item', [text('Hai')], { order: 1 }),
              el('carousel-list-item', [el('image', [text('')], { src: A })], { order: 0 }),
              el('carousel-list-item', [text('Ba')], { order: 2 }),
            ]),
          ],
        },
      ]),
    );

    expect(converted.content).toEqual([
      { type: 'carousel', content: [image(A), p(t('Hai')), p(t('Ba'))] },
    ]);
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });

  it("writes Yoopta's carousel for old clients, and reads it back unchanged", () => {
    const value = docToYoopta(carousel);
    const [block] = Object.values(value);

    expect(block?.type).toBe('Carousel');
    expect(block?.value[0]).toMatchObject({
      type: 'carousel-container',
      props: { aspect: '16:9' },
    });
    expect(
      (block?.value[0]?.['children'] as { props?: { order?: number } }[]).map(
        (item) => item.props?.order,
      ),
    ).toEqual([0, 1, 2]);
    expect(canonical(yooptaToDoc(value).doc)).toEqual(canonical(carousel));
  });

  it('reads as its lines of text', () => {
    expect(docToText(carousel)).toBe('Chú thích');
  });
});
