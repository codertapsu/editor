import { SCHEMA_ADDITIONS } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';

/**
 * One small document per schema-2 feature, for the schema ceiling's specs
 * (the composer's and the note's): every node and every attribute
 * editor-core 0.3.0 added (SCHEMA_ADDITIONS), each set to a value that draws
 * differently from schema 1. `keeps` names what must still be there once
 * the feature is lowered to schema 1, and `text` the words that must too.
 */
export interface Schema2Sample {
  name: string;
  doc: JSONContent;
  keeps: string;
  text?: string;
}

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const paragraph = (value: string): JSONContent => ({ type: 'paragraph', content: [text(value)] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const IMAGE = 'https://example.com/a.png';
const VIDEO = 'https://example.com/v.mp4';
const EMBED = {
  provider: 'youtube',
  providerId: 'dQw4w9WgXcQ',
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
};

const cell = (type: 'tableCell' | 'tableHeader', attrs: Record<string, unknown>): JSONContent => ({
  type,
  attrs,
  content: [paragraph('Ô')],
});
const table = (attrs: Record<string, unknown>, cells: JSONContent[] = [cell('tableCell', {})]): JSONContent => ({
  type: 'table',
  attrs,
  content: [{ type: 'tableRow', content: cells }],
});

export const SCHEMA_2_SAMPLES: readonly Schema2Sample[] = [
  {
    name: 'a carousel',
    doc: doc({ type: 'carousel', content: [{ type: 'image', attrs: { src: IMAGE } }, paragraph('Trang chiếu')] }),
    keeps: 'image',
    text: 'Trang chiếu',
  },
  {
    name: 'tabs',
    doc: doc({
      type: 'tabs',
      content: [{ type: 'tab', content: [{ type: 'tabTitle', content: [text('Tab một')] }, paragraph('Trong tab')] }],
    }),
    keeps: 'paragraph',
    text: 'Tab một',
  },
  {
    name: 'steps',
    doc: doc({
      type: 'steps',
      content: [{ type: 'step', content: [{ type: 'stepTitle', content: [text('Bước một')] }, paragraph('Làm thế')] }],
    }),
    keeps: 'orderedList',
    text: 'Bước một',
  },
  {
    name: 'a table of contents',
    doc: doc(
      { type: 'tableOfContents', attrs: { title: 'Mục lục' } },
      { type: 'heading', attrs: { level: 1 }, content: [text('Phần một')] },
    ),
    keeps: 'heading',
    text: 'Mục lục',
  },
  { name: 'an image aligned', doc: doc({ type: 'image', attrs: { src: IMAGE, align: 'center' } }), keeps: 'image' },
  { name: 'an image rounded', doc: doc({ type: 'image', attrs: { src: IMAGE, radius: 12 } }), keeps: 'image' },
  ...(
    [
      ['aligned', { align: 'right' }],
      ['fitted', { fit: 'cover' }],
      ['without controls', { controls: false }],
      ['looping', { loop: true }],
      ['muted', { muted: true }],
      ['playing by itself', { autoplay: true }],
    ] as const
  ).map(([what, attrs]) => ({
    name: `a video ${what}`,
    doc: doc({ type: 'video', attrs: { src: VIDEO, ...attrs } }),
    keeps: 'video',
  })),
  { name: 'an embed aligned', doc: doc({ type: 'embed', attrs: { ...EMBED, align: 'center' } }), keeps: 'embed' },
  { name: 'a table without borders', doc: doc(table({ borderless: true })), keeps: 'table', text: 'Ô' },
  { name: 'a compact table', doc: doc(table({ compact: true })), keeps: 'table', text: 'Ô' },
  ...(['tableCell', 'tableHeader'] as const).flatMap((type) =>
    (
      [
        ['a background', { background: 'blue' }],
        ['a text colour', { color: 'red' }],
        ['aligned down', { verticalAlign: 'bottom' }],
      ] as const
    ).map(([what, attrs]) => ({
      name: `a ${type === 'tableCell' ? 'cell' : 'header cell'} with ${what}`,
      doc: doc(table({}, [cell(type, attrs)])),
      keeps: 'table',
      text: 'Ô',
    })),
  ),
  {
    name: 'a dashed divider',
    doc: doc({ type: 'horizontalRule', attrs: { variant: 'dashed' } }),
    keeps: 'horizontalRule',
  },
  {
    name: 'a coloured divider',
    doc: doc({ type: 'horizontalRule', attrs: { color: 'blue' } }),
    keeps: 'horizontalRule',
  },
];

/** What the samples miss of SCHEMA_ADDITIONS: a schema-2 node or attribute no sample sets. Empty when they cover it all. */
export function uncoveredSchema2Features(): string[] {
  const used = new Set<string>();
  const visit = (node: JSONContent): void => {
    used.add(node.type ?? '');
    for (const [attr, value] of Object.entries(node.attrs ?? {})) {
      if (value !== null && value !== undefined) {
        used.add(`${node.type}.${attr}`);
      }
    }
    node.content?.forEach(visit);
  };
  SCHEMA_2_SAMPLES.forEach((sample) => visit(sample.doc));

  return [
    ...Object.keys(SCHEMA_ADDITIONS.nodes),
    ...Object.entries(SCHEMA_ADDITIONS.attrs).flatMap(([type, attrs]) =>
      Object.keys(attrs).map((attr) => `${type}.${attr}`),
    ),
  ].filter((feature) => !used.has(feature));
}
