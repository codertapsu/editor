// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { SCHEMA_ADDITIONS, SCHEMA_VERSION, attributeSchema, requiredSchema } from '../src/index.js';

const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const image = (attrs: Record<string, unknown>): JSONContent => ({
  type: 'image',
  attrs: { src: 'https://cdn.zira.app/a.png', ...attrs },
});
const video = (attrs: Record<string, unknown>): JSONContent => ({
  type: 'video',
  attrs: { src: 'https://cdn.zira.app/v.mp4', ...attrs },
});
const table = (
  attrs: Record<string, unknown>,
  cellAttrs: Record<string, unknown> = {},
): JSONContent => ({
  type: 'table',
  attrs,
  content: [
    {
      type: 'tableRow',
      content: [{ type: 'tableCell', attrs: cellAttrs, content: [{ type: 'paragraph' }] }],
    },
  ],
});
const divider = (attrs: Record<string, unknown>): JSONContent => ({
  type: 'horizontalRule',
  attrs,
});

describe('requiredSchema', () => {
  // Each draws exactly as schema 1 does, so a schema-1 client may keep editing.
  it.each<[string, JSONContent]>([
    ['an image aligned left', image({ align: 'left' })],
    ['square image corners', image({ radius: 0 })],
    ['a video that does not loop', video({ loop: false })],
    ['a video with its controls', video({ controls: true })],
    ['a video not muted, not autoplaying', video({ muted: false, autoplay: false })],
    ['a video aligned left', video({ align: 'left' })],
    ['an embed aligned left', { type: 'embed', attrs: { align: 'left' } }],
    ['a bordered table', table({ borderless: false })],
    ['a table of normal density', table({ compact: false })],
    ['a cell aligned to the top', table({}, { verticalAlign: 'top' })],
    ['a cell without a background', table({}, { background: 'transparent' })],
    ['a solid divider', divider({ variant: 'solid' })],
    ['a divider in no colour', divider({ color: 'inherit' })],
  ])('keeps %s at schema 1', (_label, node) => {
    expect(requiredSchema(doc(node))).toBe(1);
  });

  it.each<[string, JSONContent]>([
    ['a centred image', image({ align: 'center' })],
    ['rounded corners', image({ radius: 8 })],
    ['a looping video', video({ loop: true })],
    ['hidden controls', video({ controls: false })],
    ['a cropped video', video({ fit: 'cover' })],
    ['a borderless table', table({ borderless: true })],
    ['a cell aligned to the bottom', table({}, { verticalAlign: 'bottom' })],
    ['a red cell', table({}, { background: 'red' })],
    ['a dashed divider', divider({ variant: 'dashed' })],
  ])('needs schema 2 for %s', (_label, node) => {
    expect(requiredSchema(doc(node))).toBe(2);
  });

  it('needs a newer schema than any it knows for a node type or attribute it does not have', () => {
    expect(requiredSchema(doc({ type: 'futureColumns', content: [{ type: 'paragraph' }] }))).toBe(
      SCHEMA_VERSION + 1,
    );
    expect(requiredSchema(doc({ type: 'paragraph', attrs: { futureStyle: 'x' } }))).toBe(
      SCHEMA_VERSION + 1,
    );
    // An attribute it has, at its default, needs nothing.
    expect(requiredSchema(doc({ type: 'paragraph', attrs: { indent: 0, textAlign: null } }))).toBe(
      1,
    );
  });

  it('reads junk in any schema-2 attribute as drawing nothing new', () => {
    for (const [type, attrs] of Object.entries(SCHEMA_ADDITIONS.attrs)) {
      for (const attr of Object.keys(attrs)) {
        expect([type, attr, attributeSchema(type, attr, 'junk-ü')]).toEqual([type, attr, 1]);
      }
    }
  });
});
